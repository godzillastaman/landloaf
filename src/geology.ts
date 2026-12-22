/**
 * Surface geology around the edge of an area, from Macrostrat (https://macrostrat.org, CC BY 4.0).
 * It is the rock at the surface, not layers underground and not soil.
 */
import { pool, type Http } from './http.js';
import type { BakedGeology, Bounds, GeologyClass, LatLon } from './types.js';

const API = 'https://macrostrat.org/api/v2/geologic_units/map';
/** Samples along each of the four sides. */
const PER_SIDE = 16;
/** Finer maps first. */
const SCALES = ['large', 'medium', 'small', 'tiny'];

const WORDS: readonly (readonly [GeologyClass, RegExp])[] = [
  ['limestone', /\b(limestone|dolomite|dolostone|carbonate|chalk|marl)/],
  ['metamorphic', /\b(meta\w+|gneiss|schist|quartzite|amphibolite|slate|phyllite)\b/],
  ['plutonic', /\b(granit\w*|granodiorite|diorite|gabbro|pegmatite|plutonic|syenite|tonalite)\b/],
  ['volcanic', /\b(volcanics?|basalt\w*|andesit\w*|dacit\w*|rhyolit\w*|lava|pyroclastic\w*|tuff|ignimbrite)\b/],
  ['sedimentary', /\b(sedimentary|sandstone|mudstone|siltstone|shale|conglomerate|chert|turbidite)/],
  ['sediment', /\b(alluvi\w*|colluvi\w*|silt|clay|sand|gravel|peat|loess|till|deposits?|unconsolidated)\b/],
];

/** The class of one description: the rock named first wins. Null when none is named. */
export function classifyRock(text: string): GeologyClass | null {
  const t = text.toLowerCase();
  if (/sedimentary and volcanic|volcanic and sedimentary/.test(t)) return 'mixed';
  let best: GeologyClass | null = null;
  let at = Infinity;
  for (const [id, words] of WORDS) {
    const found = words.exec(t);
    if (!found) continue;
    // "sandstone deposits" is rock: the loose-sediment words only win when no rock is named
    if (id === 'sediment' && best) continue;
    if (found.index < at) {
      best = id;
      at = found.index;
    }
  }
  return best;
}

interface Unit {
  scale?: string;
  lith?: string;
  name?: string;
  descrip?: string;
  source_id?: number;
}

/** Pick the finest mapped unit that names a rock. */
export function pickUnit(units: readonly Unit[]): { rock: GeologyClass; sourceId?: number } {
  const rank = (u: Unit): number => {
    const i = SCALES.indexOf(u.scale ?? '');
    return i === -1 ? SCALES.length : i;
  };
  for (const unit of [...units].sort((a, b) => rank(a) - rank(b))) {
    const rock = classifyRock(unit.lith ?? '') ?? classifyRock(unit.name ?? '') ?? classifyRock(unit.descrip ?? '');
    if (rock) return { rock, sourceId: unit.source_id };
  }
  return { rock: 'unknown' };
}

/** Points along the edge, clockwise from the north-west corner. */
export function edgePoints([south, west, north, east]: Bounds, perSide = PER_SIDE): LatLon[] {
  const along = Array.from({ length: perSide }, (_, i) => (i + 0.5) / perSide);
  const lat = (t: number): number => south + (north - south) * t;
  const lon = (t: number): number => west + (east - west) * t;
  return [
    ...along.map((t): LatLon => [north, lon(t)]),
    ...along.map((t): LatLon => [lat(1 - t), east]),
    ...along.map((t): LatLon => [south, lon(1 - t)]),
    ...along.map((t): LatLon => [lat(t), west]),
  ];
}

export async function fetchGeology(bounds: Bounds, http: Http): Promise<BakedGeology> {
  const points = edgePoints(bounds);
  const edge = new Array<GeologyClass>(points.length).fill('unknown');
  const refs = new Map<number, string>();
  await pool(points.keys(), 4, async (i) => {
    const [lat, lon] = points[i]!;
    const url = `${API}?lat=${lat.toFixed(5)}&lng=${lon.toFixed(5)}`;
    const res = await http.get(url);
    if (res.status !== 200) throw new Error(`${url} returned ${res.status}`);
    const answer = JSON.parse(res.body.toString('utf8')) as { success?: { data?: Unit[]; refs?: Record<string, string> } };
    const { rock, sourceId } = pickUnit(answer.success?.data ?? []);
    edge[i] = rock;
    const ref = sourceId === undefined ? undefined : answer.success?.refs?.[sourceId];
    if (ref) refs.set(sourceId!, ref.trim());
  });
  const sources = [...refs].sort(([a], [b]) => a - b).map(([, ref]) => ref);
  return {
    attribution:
      'Surface geology from Macrostrat (https://macrostrat.org), CC BY 4.0.' +
      (sources.length ? ` Original maps: ${sources.join(' | ')}` : ''),
    edge,
  };
}
