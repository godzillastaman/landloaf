/** Picks a band width that a winding road can still be read at. */

/** The width of a route unless you ask for another, and the widest that `'auto'` picks. */
export const STANDARD_WIDTH = 1.8;
/** The narrowest that `'auto'` picks: below this the edge and the colours are hard to see. */
export const NARROWEST_WIDTH = 0.6;

/** A stretch is lost in the band when it gets less than this share of its length ahead. */
const AHEAD = 0.85;
/** How much of the road may be lost. Of 333 race circuits, two go over it at the standard width. */
const LOST = 0.1;
/** Distance between the places looked at, in scene units. */
const STEP = 0.2;

/** A line seen from above. A loop repeats its first point at the end, or says `closed`. */
export interface FlatLine {
  points: readonly { x: number; z: number }[];
  closed?: boolean;
}

interface Walk {
  places: [number, number][];
  step: number;
  closed: boolean;
}

/** Places along the line, the same distance apart. */
function walk({ points, closed = false }: FlatLine): Walk {
  const first = points[0];
  const last = points[points.length - 1];
  if (!first || !last) return { places: [], step: STEP, closed: false };
  const meets = Math.hypot(first.x - last.x, first.z - last.z) < 1e-6;
  const line = closed && !meets ? [...points, first] : points;
  const run = [0];
  for (let i = 1; i < line.length; i++) run.push(run[i - 1]! + Math.hypot(line[i]!.x - line[i - 1]!.x, line[i]!.z - line[i - 1]!.z));
  const length = run[run.length - 1]!;
  const count = Math.max(1, Math.round(length / STEP));
  const places: [number, number][] = [];
  let i = 0;
  for (let k = 0; k < count; k++) {
    const at = (k / count) * length;
    while (i + 2 < line.length && run[i + 1]! <= at) i++;
    const [a, b] = [line[i]!, line[Math.min(i + 1, line.length - 1)]!];
    const t = (at - run[i]!) / ((run[i + 1] ?? 0) - run[i]! || 1);
    places.push([a.x + (b.x - a.x) * t, a.z + (b.z - a.z) * t]);
  }
  return { places, step: length / count, closed: closed || (meets && points.length > 2) };
}

/** The share of the road, 0 to 1, that winds so tightly that a band of this width hides it. */
function lost(walks: readonly Walk[], width: number): number {
  let hidden = 0;
  let all = 0;
  for (const { places, step, closed } of walks) {
    // twice the width: about what the band and its edges cover
    const ahead = Math.round((width * 2) / STEP);
    const n = places.length;
    const count = closed && n > ahead ? n : n - ahead;
    for (let k = 0; k < count; k++) {
      const [a, b] = [places[k]!, places[(k + ahead) % n]!];
      if (Math.hypot(a[0] - b[0], a[1] - b[1]) < AHEAD * ahead * step) hidden++;
    }
    all += n;
  }
  return all === 0 ? 0 : hidden / all;
}

/** The widest band, up to the standard one, that keeps the bends of these roads apart. One width for all. */
export function autoWidth(lines: readonly FlatLine[]): number {
  const walks = lines.map(walk);
  for (let tenths = STANDARD_WIDTH * 10; tenths > NARROWEST_WIDTH * 10; tenths--) {
    if (lost(walks, tenths / 10) <= LOST) return tenths / 10;
  }
  return NARROWEST_WIDTH;
}
