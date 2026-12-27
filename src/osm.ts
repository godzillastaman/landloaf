/** OpenStreetMap ways, joined into one line. Used by `landloaf route`. */
import type { Http } from './http.js';

const OVERPASS = 'https://overpass-api.de/api/interpreter';

/** A way: its node ids, and the [lon, lat] of each. */
export interface OsmWay {
  id: number;
  name?: string;
  ref?: string;
  nodes: readonly number[];
  coordinates: readonly (readonly [number, number])[];
}

/** `forward` follows the first way; the other two are for loops, seen from above. */
export type RouteDirection = 'forward' | 'reverse' | 'clockwise' | 'counterclockwise';

export interface OsmRoute {
  type: 'Feature';
  properties: {
    name?: string;
    /** The road number. */
    ref?: string;
    closed: boolean;
    ways: number[];
    source: string;
    attribution: string;
    license: string;
    licenseUrl: string;
  };
  geometry: { type: 'LineString'; coordinates: [number, number][] };
}

/** Reads the ways in one request. */
export async function fetchWays(ids: readonly number[], http: Http): Promise<OsmWay[]> {
  const query = `[out:json][timeout:60];way(id:${ids.join(',')});out geom;`;
  const res = await http.get(`${OVERPASS}?data=${encodeURIComponent(query)}`);
  if (res.status === 429) throw new Error('OpenStreetMap (Overpass) is busy. Wait a minute and run the command again.');
  if (res.status !== 200) throw new Error(`OpenStreetMap (Overpass) answered ${res.status}.`);
  const data = JSON.parse(res.body.toString('utf8')) as {
    remark?: string;
    elements: { type: string; id: number; tags?: Record<string, string>; nodes: number[]; geometry: { lat: number; lon: number }[] }[];
  };
  const found = new Map(data.elements.filter((e) => e.type === 'way').map((e) => [e.id, e]));
  const missing = ids.filter((id) => !found.has(id));
  // Overpass answers 200 with a remark when it ran out of time
  if (missing.length > 0 && data.remark) throw new Error(`OpenStreetMap (Overpass) did not finish: ${data.remark}`);
  if (missing.length > 0) throw new Error(`No way with this id in OpenStreetMap: ${missing.join(', ')}.`);
  return ids.map((id) => {
    const e = found.get(id)!;
    return { id, name: e.tags?.name, ref: e.tags?.ref, nodes: e.nodes, coordinates: e.geometry.map((p) => [p.lon, p.lat] as const) };
  });
}

function metres(a: readonly [number, number], b: readonly [number, number]): number {
  const lat = (((a[1] + b[1]) / 2) * Math.PI) / 180;
  return Math.hypot((b[0] - a[0]) * Math.cos(lat), b[1] - a[1]) * 111_320;
}

interface End {
  way: OsmWay;
  node: number;
  at: readonly [number, number];
}

const endsOf = (way: OsmWay): [End, End] => [
  { way, node: way.nodes[0]!, at: way.coordinates[0]! },
  { way, node: way.nodes.at(-1)!, at: way.coordinates.at(-1)! },
];

/** The loose ends, and for each the nearest end of another way: where to look on the map. */
function gaps(ways: readonly OsmWay[], loose: readonly End[]): string {
  const all = ways.flatMap(endsOf);
  return loose
    .map((end) => {
      const others = all.filter((e) => e.way !== end.way && e.node !== end.node);
      const nearest = others.reduce<End | null>((best, e) => (!best || metres(end.at, e.at) < metres(end.at, best.at) ? e : best), null);
      const place = `way ${end.way.id} ends at ${end.at[1].toFixed(6)},${end.at[0].toFixed(6)} (node ${end.node})`;
      return `  ${place}` + (nearest ? `; the nearest other end is way ${nearest.way.id}, ${metres(end.at, nearest.at).toFixed(0)} m away` : '');
    })
    .join('\n');
}

const MAX_STEPS = 200_000;

/** Uses every way once, end to end. The order they are given in does not matter. Throws where they do not meet. */
export function joinWays(ways: readonly OsmWay[]): { coordinates: [number, number][]; closed: boolean; ways: number[] } {
  if (ways.length === 0) throw new Error('No ways to join.');
  const short = ways.find((w) => w.nodes.length < 2);
  if (short) throw new Error(`Way ${short.id} has fewer than two points.`);

  // a node where an odd number of ends meet is an end of the whole line
  const meeting = new Map<number, End[]>();
  for (const end of ways.flatMap(endsOf)) meeting.set(end.node, [...(meeting.get(end.node) ?? []), end]);
  const odd = [...meeting.values()].filter((ends) => ends.length % 2 === 1);
  if (odd.length > 2) {
    throw new Error(`These ways do not make one line: it would have ${odd.length} ends.\n${gaps(ways, odd.map((ends) => ends[0]!))}`);
  }

  type Step = { way: OsmWay; forward: boolean };
  let steps = 0;
  const walk = (start: number): Step[] | null => {
    const used = new Set<OsmWay>();
    const path: Step[] = [];
    const go = (node: number): boolean => {
      if (path.length === ways.length) return true;
      for (const end of meeting.get(node) ?? []) {
        if (used.has(end.way) || ++steps > MAX_STEPS) continue;
        const [first, last] = endsOf(end.way);
        // a way that is a loop on its own appears twice at its node; take it forwards first
        const forward = first.node === node;
        used.add(end.way);
        path.push({ way: end.way, forward });
        if (go(forward ? last.node : first.node)) return true;
        path.pop();
        used.delete(end.way);
      }
      return false;
    };
    return go(start) ? path : null;
  };

  const first = ways[0]!;
  const starts = odd.length === 2 ? odd.map((ends) => ends[0]!.node) : [first.nodes[0]!];
  const paths = starts.map(walk).filter((p) => p !== null);
  if (paths.length === 0) {
    // every end has a partner, but not with the rest: separate loops
    const reached = new Set<OsmWay>();
    const spread = (way: OsmWay): void => {
      if (reached.has(way)) return;
      reached.add(way);
      for (const end of endsOf(way)) for (const other of meeting.get(end.node)!) spread(other.way);
    };
    spread(first);
    const apart = ways.filter((w) => !reached.has(w));
    throw new Error(
      `These ways do not make one line: ${apart.length > 0 ? `${apart.map((w) => w.id).join(', ')} never meet way ${first.id}` : 'they branch too much'}.\n` +
        gaps(ways, apart.length > 0 ? endsOf(apart[0]!) : []),
    );
  }
  const path = paths.find((p) => p.find((s) => s.way === first)!.forward) ?? paths[0]!;
  if (odd.length === 0) {
    // start the loop with the first way, in its own direction
    const at = path.findIndex((s) => s.way === first);
    path.push(...path.splice(0, at));
  }
  const coordinates: [number, number][] = [];
  for (const { way, forward } of path) {
    const points = forward ? way.coordinates : [...way.coordinates].reverse();
    for (const [lon, lat] of coordinates.length > 0 ? points.slice(1) : points) coordinates.push([lon, lat]);
  }
  return { coordinates, closed: odd.length === 0, ways: path.map((s) => s.way.id) };
}

/** Twice the area inside a loop, above 0 when it runs counterclockwise on a north-up map. */
function turning(ring: readonly (readonly [number, number])[]): number {
  const [x0, y0] = ring[0]!;
  let sum = 0;
  for (let i = 0; i + 1 < ring.length; i++) {
    const [ax, ay] = ring[i]!;
    const [bx, by] = ring[i + 1]!;
    sum += (ax - x0) * (by - y0) - (bx - x0) * (ay - y0);
  }
  return sum;
}

/** One GeoJSON line from the ways, with the notice OpenStreetMap asks for inside. */
export function routeFromWays(ways: readonly OsmWay[], options: { direction?: RouteDirection; name?: string } = {}): OsmRoute {
  const joined = joinWays(ways);
  const direction = options.direction ?? 'forward';
  let turn = direction === 'reverse';
  if (direction === 'clockwise' || direction === 'counterclockwise') {
    if (!joined.closed) {
      const { coordinates } = joined;
      const gap = metres(coordinates[0]!, coordinates.at(-1)!).toFixed(0);
      throw new Error(`--direction ${direction} needs a loop, but the ways end ${gap} m apart. Use forward or reverse.`);
    }
    turn = turning(joined.coordinates) > 0 !== (direction === 'counterclockwise');
  }
  if (turn) {
    joined.coordinates.reverse();
    joined.ways.reverse();
  }
  const ref = ways.find((w) => w.ref)?.ref;
  const name = options.name ?? ways.find((w) => w.name)?.name;
  return {
    type: 'Feature',
    properties: {
      ...(name === undefined ? {} : { name }),
      ...(ref === undefined ? {} : { ref }),
      closed: joined.closed,
      ways: joined.ways,
      source: 'OpenStreetMap',
      attribution: '© OpenStreetMap contributors',
      license: 'ODbL-1.0',
      licenseUrl: 'https://www.openstreetmap.org/copyright',
    },
    geometry: { type: 'LineString', coordinates: joined.coordinates },
  };
}
