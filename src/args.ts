import { parseArgs } from 'node:util';
import { boundsFromCenter, parseBounds, parseCenter, parseLength } from './units.js';
import type { Bounds, BuiltInSourceId } from './types.js';

export interface CliPlan {
  bounds: Bounds;
  cells: number;
  name: string;
  source?: BuiltInSourceId;
  unitM?: number;
  baseM?: number;
  water?: number | false;
  geology?: boolean;
  out: string;
}

export const HELP = `landloaf: bake a real place into a small 3D terrain file.

To write a road or a circuit from OpenStreetMap instead: landloaf route --help

Pick the area one of two ways:
  --bounds S,W,N,E            south,west,north,east in degrees
  --center LAT,LON --size 7km a square around a point (use m or km; a bare number is refused)

Options:
  --cells N      cells along the longer side, 16 to 512 (default 128)
  --unit M       height step in metres (default: 0.1 if the area spans under 120 m, else 1)
  --base WHERE   where the sides end: sea, or a height in metres (default: just under the lowest point)
  --water WHAT   sea, none, or a level in metres (default: the viewer decides)
  --geology      also record the surface geology along the edge (from Macrostrat)
  --name NAME    name stored in the file (default: terrain)
  --out FILE     output file (default: NAME.json)
  --source ID    glo30 or terrain-tiles (default: chosen automatically)
  -h, --help     show this help
  -v, --version  show the version

Example:
  npx landloaf --center 38.6974,141.1351 --size 7km --name naganuma
`;

/** Turns command-line words into a plan. Returns null when help or version was asked. Throws on a bad value. */
export function resolveArgs(argv: string[]): CliPlan | 'help' | 'version' {
  const { values } = parseArgs({
    args: argv,
    allowPositionals: false,
    strict: true,
    options: {
      bounds: { type: 'string' },
      center: { type: 'string' },
      size: { type: 'string' },
      cells: { type: 'string' },
      unit: { type: 'string' },
      base: { type: 'string' },
      water: { type: 'string' },
      geology: { type: 'boolean' },
      name: { type: 'string' },
      out: { type: 'string', short: 'o' },
      source: { type: 'string' },
      help: { type: 'boolean', short: 'h' },
      version: { type: 'boolean', short: 'v' },
    },
  });
  if (values.help) return 'help';
  if (values.version) return 'version';

  let bounds: Bounds;
  if (values.bounds) {
    if (values.center || values.size) throw new Error('Use either --bounds, or --center with --size, not both.');
    bounds = parseBounds(values.bounds);
  } else if (values.center) {
    if (!values.size) throw new Error('--center needs --size, for example --size 7km.');
    const [lat, lon] = parseCenter(values.center);
    bounds = boundsFromCenter(lat, lon, parseLength(values.size));
  } else {
    throw new Error('Tell me where: use --bounds S,W,N,E, or --center LAT,LON --size 7km. See --help.');
  }

  const cells = values.cells === undefined ? 128 : Number(values.cells);
  if (!(Number.isInteger(cells) && cells >= 16 && cells <= 512)) throw new Error('--cells must be an integer from 16 to 512.');

  const unitM = values.unit === undefined ? undefined : Number(values.unit);
  if (unitM !== undefined && !(unitM > 0)) throw new Error('--unit must be a number of metres above 0, for example 0.1.');

  const baseM = values.base === undefined ? undefined : values.base === 'sea' ? 0 : Number(values.base || NaN);
  if (baseM !== undefined && !Number.isFinite(baseM)) throw new Error('--base must be sea or a height in metres, for example --base 0.');

  const water =
    values.water === undefined ? undefined : values.water === 'none' ? false : values.water === 'sea' ? 0 : Number(values.water || NaN);
  if (typeof water === 'number' && !Number.isFinite(water))
    throw new Error('--water must be sea, none, or a level in metres, for example --water sea.');

  const name = values.name ?? 'terrain';
  if (!/^[\w-]+$/.test(name)) throw new Error('--name may only contain letters, digits, _ and -.');

  let source: BuiltInSourceId | undefined;
  if (values.source !== undefined) {
    if (values.source !== 'glo30' && values.source !== 'terrain-tiles') throw new Error('--source must be glo30 or terrain-tiles.');
    source = values.source;
  }

  return { bounds, cells, name, source, unitM, baseM, water, geology: values.geology, out: values.out ?? `${name}.json` };
}
