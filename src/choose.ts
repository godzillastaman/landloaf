import { makeGrid } from './grid.js';
import type { Bounds, BuiltInSourceId, ElevationSource, SourceId } from './types.js';

/** Points lower than this are treated as sea. */
export const SEA_M = -10;
/** If more than this share of points is sea, use Terrain Tiles (GLO-30 has no sea). */
export const SEA_SHARE = 0.05;
/** Above this long side, use Terrain Tiles (fewer, bigger requests). */
export const WIDE_KM = 50;

export type Sources = Record<BuiltInSourceId, ElevationSource>;

/**
 * Picks the source for an area and says why. The reason is saved in the output.
 * Thresholds are starting values, not measured optima.
 */
export async function chooseSource(
  bounds: Bounds,
  sources: Sources,
  forced?: SourceId,
): Promise<{ id: SourceId; reason: string }> {
  if (forced) return { id: forced, reason: 'chosen with --source' };
  const probe = makeGrid(bounds, 64);
  const heights = await sources['terrain-tiles'].sample(probe.points, { spacingM: probe.cellM / 2, midLat: probe.midLat });
  const sea = heights.filter((m) => m < SEA_M).length / heights.length;
  if (sea > SEA_SHARE) return { id: 'terrain-tiles', reason: `${Math.round(sea * 100)}% of the area is below ${SEA_M} m (sea, or low ground such as a basin)` };
  const longKm = Math.max(probe.widthM, probe.depthM) / 1000;
  if (longKm > WIDE_KM) return { id: 'terrain-tiles', reason: `wide area (${Math.round(longKm)} km on the long side)` };
  return { id: 'glo30', reason: `small land area (${Math.round(longKm)} km on the long side)` };
}
