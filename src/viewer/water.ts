import type { BakedTerrain } from '../types.js';

/** A flat area must cover at least this share of the grid to count as a water surface. */
const FLAT_SHARE = 0.08;

/**
 * Guess where the water is, in metres. A guess, not a measurement:
 * 1. If one height covers a big share of the grid and sits in the lower half of the range,
 *    that is taken as a lake (the sources flatten lakes to one height).
 * 2. Otherwise, if the area crosses 0 m, 0 m is taken as sea level.
 * 3. Otherwise there is no water (`null`).
 */
export function detectWaterLevelM(t: BakedTerrain): number | null {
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
  if (bestCount / t.heights.length >= FLAT_SHARE && level - t.minM <= range / 2) return level;

  if (t.minM < 0 && t.maxM > 0) return 0;
  return null;
}
