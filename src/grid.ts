import { METRES_PER_DEGREE } from './units.js';
import type { Bounds, LatLon } from './types.js';

export interface Grid {
  bounds: Bounds;
  midLat: number;
  widthM: number;
  depthM: number;
  cellM: number;
  cols: number;
  rows: number;
  /** Four sample points per grid point (a 2×2 pattern inside the cell), row by row. */
  points: LatLon[];
}

/** `cells` is the number of cells along the longer side. */
export function makeGrid(bounds: Bounds, cells: number): Grid {
  const [south, west, north, east] = bounds;
  const midLat = (south + north) / 2;
  const widthM = (east - west) * METRES_PER_DEGREE * Math.cos((midLat * Math.PI) / 180);
  const depthM = (north - south) * METRES_PER_DEGREE;
  const cellM = Math.max(widthM, depthM) / cells;
  const cols = Math.round(widthM / cellM) + 1;
  const rows = Math.round(depthM / cellM) + 1;
  const points: LatLon[] = [];
  for (let r = 0; r < rows; r++)
    for (let c = 0; c < cols; c++)
      for (const oy of [-0.25, 0.25])
        for (const ox of [-0.25, 0.25])
          points.push([
            north - ((r + oy) / (rows - 1)) * (north - south),
            west + ((c + ox) / (cols - 1)) * (east - west),
          ]);
  return { bounds, midLat, widthM, depthM, cellM, cols, rows, points };
}
