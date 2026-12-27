import { parseArgs } from 'node:util';
import type { RouteDirection } from './osm.js';

export interface RoutePlan {
  ways: number[];
  direction: RouteDirection;
  name?: string;
  out: string;
}

export const ROUTE_HELP = `landloaf route: write a road or a circuit from OpenStreetMap as one GeoJSON line.

  --way IDS         way ids, with commas, in any order (openstreetmap.org shows them)

Options:
  --direction WAY   forward (as the first way, the default), reverse,
                    or for a loop: clockwise, counterclockwise
  --name NAME       name stored in the file (default: the name on the map)
  --out FILE        output file (default: route.geojson)
  -h, --help        show this help

The data is © OpenStreetMap contributors, under the ODbL. Show that notice wherever
you show the line: https://www.openstreetmap.org/copyright

Example:
  npx landloaf route --way 43598473 --out course.geojson
`;

const DIRECTIONS: readonly string[] = ['forward', 'reverse', 'clockwise', 'counterclockwise'] satisfies RouteDirection[];

export function resolveRouteArgs(argv: string[]): RoutePlan | 'help' {
  const { values } = parseArgs({
    args: argv,
    allowPositionals: false,
    strict: true,
    options: {
      way: { type: 'string', multiple: true },
      direction: { type: 'string' },
      name: { type: 'string' },
      out: { type: 'string', short: 'o' },
      help: { type: 'boolean', short: 'h' },
    },
  });
  if (values.help) return 'help';
  const words = (values.way ?? []).flatMap((s) => s.split(',')).map((s) => s.trim()).filter((s) => s !== '');
  if (words.length === 0) throw new Error('Tell me which ways: --way 123,456. See landloaf route --help.');
  const bad = words.find((s) => !/^[1-9]\d*$/.test(s));
  if (bad !== undefined) throw new Error(`--way takes way ids, which are whole numbers. This is not one: ${bad}`);
  const direction = values.direction ?? 'forward';
  if (!DIRECTIONS.includes(direction)) throw new Error(`--direction must be one of: ${DIRECTIONS.join(', ')}.`);
  return { ways: [...new Set(words.map(Number))], direction: direction as RouteDirection, name: values.name, out: values.out ?? 'route.geojson' };
}
