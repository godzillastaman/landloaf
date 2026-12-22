import type { BakedTerrain } from '../types.js';

export interface TerrainArrays {
  /** x, y, z per grid point. x runs west to east, z north to south, y is up. */
  positions: Float32Array;
  /** Real height of each grid point, in metres. */
  heightsM: Float32Array;
  /** Two triangles per grid cell, facing up. */
  indices: Uint32Array;
  /** Scene size of the area. */
  width: number;
  depth: number;
  /** Scene units per metre of height, after exaggeration. */
  yPerM: number;
}

/**
 * Turn a baked file into plain arrays. The area is `widthUnits` wide in the scene,
 * and the lowest point sits at y = 0. No three.js here, so this is easy to test.
 */
export function buildTerrainArrays(
  t: BakedTerrain,
  options: { exaggeration: number; widthUnits?: number },
): TerrainArrays {
  const { cols, rows } = t;
  if (cols < 2 || rows < 2 || t.heights.length !== cols * rows) {
    throw new Error(`The file is not a ${cols}×${rows} grid (it holds ${t.heights.length} heights).`);
  }
  const width = options.widthUnits ?? 100;
  const depth = (width * t.depthM) / t.widthM;
  const unit = width / t.widthM;
  const yPerM = unit * options.exaggeration;

  const positions = new Float32Array(cols * rows * 3);
  const heightsM = new Float32Array(cols * rows);
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const i = r * cols + c;
      const h = t.minM + t.heights[i] * t.unitM;
      heightsM[i] = h;
      positions[i * 3] = -width / 2 + (c * width) / (cols - 1);
      positions[i * 3 + 1] = (h - t.minM) * yPerM;
      positions[i * 3 + 2] = -depth / 2 + (r * depth) / (rows - 1);
    }
  }

  const indices = new Uint32Array((cols - 1) * (rows - 1) * 6);
  let k = 0;
  for (let r = 0; r < rows - 1; r++) {
    for (let c = 0; c < cols - 1; c++) {
      const a = r * cols + c;
      const b = a + 1;
      const d = a + cols;
      const e = d + 1;
      indices[k++] = a;
      indices[k++] = d;
      indices[k++] = b;
      indices[k++] = b;
      indices[k++] = d;
      indices[k++] = e;
    }
  }
  return { positions, heightsM, indices, width, depth, yPerM };
}
