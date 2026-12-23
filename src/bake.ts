import { fetchGeology } from './geology.js';
import { chooseSource, type Sources } from './choose.js';
import { SAMPLES_PER_POINT, makeGrid } from './grid.js';
import { createHttp, type Http } from './http.js';
import { createGlo30 } from './sources/glo30.js';
import { createTerrainTiles } from './sources/terrain-tiles.js';
import {
  NoCoverageError,
  type BakedTerrain,
  type Bounds,
  type BuiltInSourceId,
  type ElevationSource,
  type SourceId,
} from './types.js';
import { chooseContourStepM } from './viewer/contour.js';
import { validateBounds } from './units.js';

export interface BakeOptions {
  bounds: Bounds;
  /** Cells along the longer side. 16 to 512. Default 128. */
  cells?: number;
  name?: string;
  /** Height step stored in the file, in metres. Default: 0.1 for flat areas, else 1. */
  unitM?: number;
  /** Height in metres where the sides of the block end (0 is sea level). Default: just under the lowest point. */
  baseM?: number;
  /** Water level in metres (0 is sea level), or `false` for none. Default: left to the viewer. */
  water?: number | false;
  /** Also record the surface geology along the edge (from Macrostrat). Default false. */
  geology?: boolean;
  /** Skip the automatic choice: a built-in id, or your own source. */
  source?: BuiltInSourceId | ElevationSource;
  http?: Http;
  /** Replace the built-in sources (for tests). To use your own, pass it as `source`. */
  sources?: Sources;
}

export async function bake(options: BakeOptions): Promise<BakedTerrain> {
  const bounds = validateBounds(options.bounds);
  const cells = options.cells ?? 128;
  if (!(Number.isInteger(cells) && cells >= 16 && cells <= 512)) throw new Error('cells must be an integer from 16 to 512.');
  if (options.unitM !== undefined && !(options.unitM > 0)) throw new Error('unitM must be more than 0.');
  if (options.baseM !== undefined && !Number.isFinite(options.baseM)) throw new Error('baseM must be a number of metres.');
  if (typeof options.water === 'number' && !Number.isFinite(options.water)) throw new Error('water must be a number of metres, or false.');
  const http = options.http ?? createHttp();
  const sources = options.sources ?? { glo30: createGlo30(http), 'terrain-tiles': createTerrainTiles(http) };

  const own = typeof options.source === 'object' ? options.source : undefined;
  const forced = typeof options.source === 'string' ? options.source : undefined;
  let id: SourceId;
  let reason: string;
  if (own) ({ id, reason } = { id: own.id, reason: 'your own source' });
  else ({ id, reason } = await chooseSource(bounds, sources, forced));
  let source = own ?? sources[id as BuiltInSourceId];
  const grid = makeGrid(bounds, cells);
  const ctx = { spacingM: grid.cellM / 2, midLat: grid.midLat };
  let values: Float32Array;
  try {
    values = await source.sample(grid.points, ctx);
  } catch (e) {
    // GLO-30 has no tile here (sea, or a country that is not public). Fall back unless the user forced it.
    if (!(e instanceof NoCoverageError) || options.source) throw e;
    id = 'terrain-tiles';
    reason = 'GLO-30 has no data here';
    source = sources['terrain-tiles'];
    values = await source.sample(grid.points, ctx);
  }

  // Average the sub-samples of each grid point.
  const meters = new Float32Array(grid.cols * grid.rows);
  for (let i = 0; i < meters.length; i++) {
    let sum = 0;
    for (let j = 0; j < SAMPLES_PER_POINT; j++) sum += values[i * SAMPLES_PER_POINT + j]!;
    meters[i] = sum / SAMPLES_PER_POINT;
  }
  let lo = Infinity;
  let hi = -Infinity;
  for (const m of meters) {
    if (m < lo) lo = m;
    if (m > hi) hi = m;
  }
  // Flat areas keep tenths of a metre; mountains do not need them.
  const unitM = options.unitM ?? (hi - lo < 120 ? 0.1 : 1);
  const minM = Math.round(Math.floor(lo / unitM) * unitM * 10) / 10;
  const maxM = Math.round(Math.ceil(hi / unitM) * unitM * 10) / 10;
  const range = Math.max(maxM - minM, 1);
  const longM = Math.max(grid.widthM, grid.depthM);
  const geology = options.geology ? await fetchGeology(bounds, http) : undefined;

  return {
    version: 1,
    ...(geology ? { geology } : {}),
    name: options.name ?? 'terrain',
    source: { id, label: source.label, reason, attribution: source.attribution },
    bounds,
    widthM: Math.round(grid.widthM),
    depthM: Math.round(grid.depthM),
    cols: grid.cols,
    rows: grid.rows,
    minM,
    maxM,
    unitM,
    heights: Array.from(meters, (m) => Math.round((m - minM) / unitM)),
    hints: {
      exaggeration: Math.round(Math.min(30, Math.max(1, (0.1 * longM) / range)) * 2) / 2,
      contourStepM: chooseContourStepM(range, 20),
      ...(options.baseM === undefined ? {} : { baseM: options.baseM }),
      ...(options.water === undefined ? {} : { water: options.water }),
    },
  };
}
