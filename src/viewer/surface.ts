/**
 * Plain numbers for the terrain surface: the height grid, the smooth interpolation and the mesh
 * arrays. No three.js and no DOM, so all of it is easy to test.
 */
import type { BakedTerrain } from '../types.js';

/** A point on the ground plane of the scene. x runs east, z runs south. */
export interface GroundPoint {
  x: number;
  z: number;
}

/**
 * Heights on a regular grid that is already placed in a scene. Use this when your scene has its
 * own coordinates, for example a line that was projected some other way.
 */
export interface HeightGrid {
  cols: number;
  rows: number;
  /** Metres, row by row from the north-west corner. */
  heightsM: ArrayLike<number>;
  /** Scene position of the north-west point. */
  x0: number;
  z0: number;
  /** Scene distance between points. */
  cellX: number;
  cellZ: number;
  /** Scene units of height per metre. */
  yPerM: number;
}

export interface PlacementOptions {
  /** Scene width of the area when `toScene` is not given. Default 100, centred on the origin. */
  widthUnits?: number;
  /** Vertical exaggeration. Default: the file's hint. */
  exaggeration?: number;
  /** Scene units of height per metre. Overrides `exaggeration`. */
  yPerM?: number;
  /** Your own projection, so the terrain lines up with what you already draw. */
  toScene?: (lat: number, lon: number) => GroundPoint;
}

/** Where a place is in the scene. Without `toScene`, a straight stretch of the baked bounds. */
export function sceneProjection(
  t: BakedTerrain,
  options: PlacementOptions = {},
): (lat: number, lon: number) => GroundPoint {
  if (options.toScene) return options.toScene;
  const [south, west, north, east] = t.bounds;
  const width = options.widthUnits ?? 100;
  const depth = (width * t.depthM) / t.widthM;
  return (lat, lon) => ({
    x: -width / 2 + ((lon - west) / (east - west)) * width,
    z: -depth / 2 + ((north - lat) / (north - south)) * depth,
  });
}

export function gridFromBaked(t: BakedTerrain, options: PlacementOptions = {}): HeightGrid {
  const { cols, rows } = t;
  if (cols < 2 || rows < 2 || t.heights.length !== cols * rows) {
    throw new Error(`The file is not a ${cols}×${rows} grid (it holds ${t.heights.length} heights).`);
  }
  const [south, west, north, east] = t.bounds;
  const toScene = sceneProjection(t, options);
  const nw = toScene(north, west);
  const se = toScene(south, east);
  const sceneWidth = se.x - nw.x;
  const exaggeration = options.exaggeration ?? t.hints.exaggeration;
  return {
    cols,
    rows,
    heightsM: Float64Array.from(t.heights, (h) => t.minM + h * t.unitM),
    x0: nw.x,
    z0: nw.z,
    cellX: sceneWidth / (cols - 1),
    cellZ: (se.z - nw.z) / (rows - 1),
    yPerM: options.yPerM ?? (exaggeration * sceneWidth) / t.widthM,
  };
}

/** A smooth curve through four points (Catmull-Rom), between p1 and p2. */
function cubic(p0: number, p1: number, p2: number, p3: number, t: number): number {
  return p1 + 0.5 * t * (p2 - p0 + t * (2 * p0 - 5 * p1 + 4 * p2 - p3 + t * (3 * (p1 - p2) + p3 - p0)));
}

/**
 * Height in metres at a grid position (column and row, fractions allowed), from the 16 points
 * around it. On a grid point it is the stored value. Outside the grid the edge value is used.
 */
export function sampleHeightM(grid: HeightGrid, col: number, row: number): number {
  const c = Math.min(grid.cols - 1, Math.max(0, col));
  const r = Math.min(grid.rows - 1, Math.max(0, row));
  const c1 = Math.floor(c);
  const r1 = Math.floor(r);
  const at = (x: number, y: number): number =>
    grid.heightsM[Math.min(grid.rows - 1, Math.max(0, y)) * grid.cols + Math.min(grid.cols - 1, Math.max(0, x))];
  const line = (y: number): number => cubic(at(c1 - 1, y), at(c1, y), at(c1 + 1, y), at(c1 + 2, y), c - c1);
  return cubic(line(r1 - 1), line(r1), line(r1 + 1), line(r1 + 2), r - r1);
}

/** Height in metres under a point of the scene. */
export function heightAtScene(grid: HeightGrid, x: number, z: number): number {
  return sampleHeightM(grid, (x - grid.x0) / grid.cellX, (z - grid.z0) / grid.cellZ);
}

export interface SurfaceArrays {
  cols: number;
  rows: number;
  positions: Float32Array;
  /** Height of each vertex in metres above `zeroM`. */
  heights: Float32Array;
  /** Normals with the slope exaggerated, used only for shading. */
  slopes: Float32Array;
  uvs: Float32Array;
  /** Two triangles per cell, facing up. */
  indices: Uint32Array;
  minM: number;
  maxM: number;
  /** How much of the vertex is flat water, 0 to 1; 0.5 is the shore. All 0 without a lake. */
  wet: Float32Array;
}

export function buildSurface(
  grid: HeightGrid,
  options: {
    zeroM: number;
    upsample: number;
    slopeExaggeration: number;
    /** A lake: grid points marked 1 are flattened to `levelM`. */
    lake?: { mask: Uint8Array; levelM: number };
  },
): SurfaceArrays {
  const factor = options.upsample;
  const cols = (grid.cols - 1) * factor + 1;
  const rows = (grid.rows - 1) * factor + 1;
  const cellX = grid.cellX / factor;
  const cellZ = grid.cellZ / factor;

  const positions = new Float32Array(cols * rows * 3);
  const heights = new Float32Array(cols * rows);
  const slopes = new Float32Array(cols * rows * 3);
  const uvs = new Float32Array(cols * rows * 2);
  const wet = new Float32Array(cols * rows);
  const { lake } = options;
  /** The mask, blended between the grid points around the vertex. Half and more is water. */
  const wetness = (c: number, r: number): number => {
    if (!lake) return 0;
    const x = c / factor;
    const y = r / factor;
    const x0 = Math.floor(x);
    const y0 = Math.floor(y);
    const x1 = Math.min(grid.cols - 1, x0 + 1);
    const y1 = Math.min(grid.rows - 1, y0 + 1);
    const at = (i: number, j: number): number => lake.mask[j * grid.cols + i];
    const top = at(x0, y0) * (1 - (x - x0)) + at(x1, y0) * (x - x0);
    const bottom = at(x0, y1) * (1 - (x - x0)) + at(x1, y1) * (x - x0);
    return top * (1 - (y - y0)) + bottom * (y - y0);
  };
  let minM = Infinity;
  let maxM = -Infinity;
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const i = r * cols + c;
      wet[i] = wetness(c, r);
      let height = wet[i] >= 0.5 ? lake!.levelM : sampleHeightM(grid, c / factor, r / factor);
      // the smoothing dips under the water beside a shore; ground there stays at the surface
      if (wet[i] > 0 && wet[i] < 0.5) height = Math.max(height, lake!.levelM);
      const m = height - options.zeroM;
      heights[i] = m;
      minM = Math.min(minM, heights[i]);
      maxM = Math.max(maxM, heights[i]);
      positions.set([grid.x0 + c * cellX, m * grid.yPerM, grid.z0 + r * cellZ], i * 3);
      uvs.set([c / (cols - 1), r / (rows - 1)], i * 2);
    }
  }

  const at = (c: number, r: number): number =>
    heights[Math.min(rows - 1, Math.max(0, r)) * cols + Math.min(cols - 1, Math.max(0, c))];
  const k = grid.yPerM * options.slopeExaggeration;
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const dx = ((at(c + 1, r) - at(c - 1, r)) * k) / (2 * cellX);
      const dz = ((at(c, r + 1) - at(c, r - 1)) * k) / (2 * cellZ);
      const len = Math.hypot(dx, 1, dz);
      slopes.set([-dx / len, 1 / len, -dz / len], (r * cols + c) * 3);
    }
  }

  const indices = new Uint32Array((cols - 1) * (rows - 1) * 6);
  let n = 0;
  for (let r = 0; r < rows - 1; r++) {
    for (let c = 0; c < cols - 1; c++) {
      const a = r * cols + c;
      indices.set([a, a + cols, a + 1, a + 1, a + cols, a + cols + 1], n);
      n += 6;
    }
  }
  return { cols, rows, positions, heights, slopes, uvs, indices, minM, maxM, wet };
}
