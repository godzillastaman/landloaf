/** Many routes from one file, with rules that pick roads by their properties. */
import type { TerrainHandle } from '../viewer/terrain.js';
import { type Position, type RoutePoint, clipToBlock } from './path.js';
import { type RouteEffect, type RouteEffectType, type RouteHandle, type RouteOptions, addRoute, together } from './route.js';
import { autoWidth } from './width.js';

type Properties = Record<string, unknown>;

interface AnyFeature {
  type: 'Feature';
  properties?: object | null;
  geometry: { type: string; coordinates?: unknown } | null;
}

/** GeoJSON with LineStrings or MultiLineStrings. Points and areas in it are passed over. */
export type RouteCollection = { type: 'FeatureCollection'; features: readonly AnyFeature[] } | AnyFeature;

/** `{ name: 'Main St' }`, `{ ref: ['1', '36'] }` (any of them), or a function. */
export type RouteWhere = Record<string, unknown> | ((properties: Properties, index: number) => boolean);

/** Options for the roads that match `where`. `hidden` leaves them out. */
export interface RouteRule extends RouteOptions {
  where: RouteWhere;
  hidden?: boolean;
}

export interface RoutesOptions extends RouteOptions {
  /** Read from the first to the last; where two match, the later one wins, option by option. */
  rules?: readonly RouteRule[];
}

export interface RoutesHandle {
  /** What was drawn. A road that leaves the area and comes back is more than one. */
  readonly routes: readonly { properties: Properties; route: RouteHandle }[];
  /** Change options or rules for all of them. What you leave out stays. */
  update(patch: RoutesOptions): void;
  setDraw(amount: number, where?: RouteWhere): void;
  setLight(height: number | null, where?: RouteWhere): void;
  setGlowStrength(strength: number, where?: RouteWhere): void;
  setEffect(effect: RouteEffectType | RouteEffect | null, where?: RouteWhere): void;
  setTime(seconds: number | null): void;
  /** Read the theme again, after `terrain.update({ theme })`. */
  recolor(): void;
  dispose(): void;
}

function matches(where: RouteWhere, properties: Properties, index: number): boolean {
  if (typeof where === 'function') return where(properties, index);
  return Object.entries(where).every(([key, wanted]) => (Array.isArray(wanted) ? wanted.includes(properties[key]) : properties[key] === wanted));
}

function linesOf(feature: AnyFeature): readonly (readonly Position[])[] {
  if (feature.geometry?.type === 'LineString') return [feature.geometry.coordinates as readonly Position[]];
  if (feature.geometry?.type === 'MultiLineString') return feature.geometry.coordinates as readonly (readonly Position[])[];
  return [];
}

/** Draws every line of a file. No road glows unless an option or a rule says so. */
export function addRoutes(terrain: TerrainHandle, data: RouteCollection, options: RoutesOptions = {}): RoutesHandle {
  const features = data.type === 'FeatureCollection' ? data.features : [data];
  if (!features.some((f) => linesOf(f).length > 0)) throw new Error('addRoutes needs GeoJSON with at least one LineString.');
  let current = options;
  let drawn: { properties: Properties; index: number; route: RouteHandle }[] = [];

  const draw = (): void => {
    const { rules = [], ...common } = current;
    const { width, depth } = terrain.size;
    const pieces: { properties: Properties; index: number; piece: RoutePoint[]; own: RouteOptions }[] = [];
    features.forEach((feature, index) => {
      const properties = (feature.properties ?? {}) as Properties;
      let own: RouteOptions = common;
      let hidden = false;
      for (const { where, hidden: hide, ...rest } of rules) {
        if (!matches(where, properties, index)) continue;
        own = { ...own, ...rest };
        hidden = hide ?? hidden;
      }
      if (hidden) return;
      for (const line of linesOf(feature)) {
        const points = line.map(([lon, lat, heightM]): RoutePoint => {
          const { x, z } = terrain.project(lat!, lon!);
          return heightM === undefined ? { x, z } : { x, z, heightM };
        });
        for (const piece of clipToBlock(points, width / 2, depth / 2)) pieces.push({ properties, index, piece, own });
      }
    });
    // one width for every road that asks for 'auto', so a map does not mix thick and thin by chance
    const auto = pieces.filter(({ own }) => own.width === 'auto');
    const shared = auto.length > 0 ? autoWidth(auto.map(({ piece }) => ({ points: piece }))) : undefined;
    for (const { properties, index, piece, own } of pieces) {
      drawn.push({ properties, index, route: addRoute(terrain, piece, own.width === 'auto' ? { ...own, width: shared! } : own) });
    }
  };
  const clear = (): void => {
    for (const { route } of drawn) route.dispose();
    drawn = [];
  };
  const each = (where: RouteWhere | undefined, work: (route: RouteHandle) => void): void => {
    for (const { properties, index, route } of drawn) if (!where || matches(where, properties, index)) work(route);
  };

  const redraw = (): void =>
    together(terrain, () => {
      clear();
      try {
        draw();
      } catch (e) {
        // half a map is worse than none
        clear();
        throw e;
      }
    });
  redraw();

  return {
    get routes() {
      return drawn;
    },
    update(patch) {
      current = { ...current, ...patch };
      redraw();
    },
    setDraw: (amount, where) => each(where, (r) => r.setDraw(amount)),
    setLight: (height, where) => each(where, (r) => r.setLight(height)),
    setGlowStrength: (strength, where) => each(where, (r) => r.setGlowStrength(strength)),
    setEffect: (effect, where) => each(where, (r) => r.setEffect(effect)),
    setTime: (seconds) => each(undefined, (r) => r.setTime(seconds)),
    recolor: () => each(undefined, (r) => r.recolor()),
    dispose: () => together(terrain, clear),
  };
}
