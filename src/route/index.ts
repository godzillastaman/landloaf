/**
 * A route on the terrain: a band coloured by height, with a dark pearl edge and a curtain
 * hanging under it. Loaded on its own (`landloaf/route`), so terrain-only pages stay small.
 */
import * as THREE from 'three';
import type { TerrainHandle } from '../viewer/terrain.js';
import { type ColorValue, type ThemeStop, ROUTE_STOPS } from '../viewer/themes.js';
import { mixVivid } from './color.js';
import { type RouteGeoJSON, type RoutePoint, type Vec3, asLoop, coordinatesOf, fractions, leftOf, smooth } from './path.js';
import { FRAGMENT, VERTEX } from './shader.js';

export type { LineString, Position, RouteGeoJSON, RoutePoint } from './path.js';

/**
 * `raised` a lifted band with a dark edge, `flat` a glossy band on the ground, `casing` a band with a
 * solid outline, `dashed` short strokes, `line` a fine line, `tube` a round pipe.
 */
export type RouteStyle = 'raised' | 'flat' | 'casing' | 'dashed' | 'line' | 'tube';

/**
 * Light on a route, for any style: `curtain` hangs below it, `rise` stands above it. No route has one
 * unless you ask.
 */
export type RouteGlow = 'none' | 'curtain' | 'rise';

export interface RouteOptions {
  /** How the line is drawn. Default `'raised'`. */
  style?: RouteStyle;
  /** Routes with the same number merge where they cross; a higher number is drawn over. Default 0. */
  order?: number;
  /** Default `'none'`. */
  glow?: RouteGlow;
  /** How strong the glow is: 0 off, 1 the usual, 1.8 strong. Default 1. */
  glowStrength?: number;
  /** Heights in metres for the first and last colour. Default: the lowest and highest ground of the area. */
  heightRange?: readonly [number, number];
  /** Is it a loop? Default: yes when the last point repeats the first. */
  closed?: boolean;
  /** Width of the coloured band in scene units (the area is 100 wide). Default 1.8. */
  width?: number;
  /** Colours from the lowest point to the highest. Default: the theme's `route`, else blue, amber, red. */
  colors?: readonly ColorValue[] | readonly ThemeStop[];
  /** The dark edge beside the band. `false` leaves it out. Default: black pearl. */
  edge?: false | { color?: ColorValue; finish?: 'pearl' | 'matte' };
  /** Draw over the hills, so the route is never hidden. Default true. */
  onTop?: boolean;
  /** Points added between each pair, 1 (none) to 8. Default 4. */
  smoothing?: number;
}

export interface RouteHandle {
  /** Already added to the terrain's object. */
  object: THREE.Group;
  /** Show the route from its start: 0 nothing, 1 all of it. */
  setDraw(amount: number): void;
  /** A light at this height, 0 (lowest) to 1 (highest). `null` turns it off. */
  setLight(height: number | null): void;
  /** Change how strong the glow is: 0 off, 1 the usual. */
  setGlowStrength(strength: number): void;
  /** Read the theme again, after `terrain.update({ theme })`. */
  recolor(): void;
  dispose(): void;
}

/** `side` is the height colour softened with grey, which gives the curtain its milky light. */
type Role = 'surface' | 'side' | 'deep' | 'ink' | 'case';

interface Ring {
  side: number;
  y: number;
}

/** The ground shadows of every route on a terrain, so one route does not remove another's. */
const shadows = new WeakMap<TerrainHandle, Set<{ x: number; z: number }[]>>();

/** The longest stretch, in scene units, before a point is added to keep a road on the ground. */
const GROUND_STEP = 0.8;

const PEARL_INK = new THREE.Color().setRGB(0.0035, 0.004, 0.006);

function stopsOf(colors: readonly ColorValue[] | readonly ThemeStop[]): readonly ThemeStop[] {
  if (colors.length === 0) throw new Error('A route needs at least one colour.');
  const first = colors[0];
  if (typeof first === 'object' && 'at' in first) return colors as readonly ThemeStop[];
  return (colors as readonly ColorValue[]).map((color, i) => ({ at: colors.length === 1 ? 0 : i / (colors.length - 1), color }));
}

function colorAt(stops: readonly ThemeStop[], t: number): THREE.Color {
  const k = stops.findIndex((s) => s.at >= t);
  if (k === 0) return new THREE.Color(stops[0].color as THREE.Color);
  if (k < 0) return new THREE.Color(stops[stops.length - 1].color as THREE.Color);
  const [a, b] = [stops[k - 1], stops[k]];
  const mixed = mixVivid(new THREE.Color(a.color as THREE.Color), new THREE.Color(b.color as THREE.Color), (t - a.at) / (b.at - a.at || 1));
  return new THREE.Color().setRGB(mixed.r, mixed.g, mixed.b);
}

export function addRoute(terrain: TerrainHandle, route: RouteGeoJSON | readonly RoutePoint[], options: RouteOptions = {}): RouteHandle {
  const stops: { x: number; z: number; y?: number }[] =
    'type' in route
      ? coordinatesOf(route).map(([lon, lat, m]) => {
          const p = terrain.project(lat, lon);
          return { x: p.x, z: p.z, ...(m === undefined ? {} : { y: terrain.heightToY(m) }) };
        })
      : route.map((p) => ({ x: p.x, z: p.z, ...(p.heightM === undefined ? {} : { y: terrain.heightToY(p.heightM) }) }));
  // a road without its own heights follows the ground, also between points that are far apart
  const raw: Vec3[] = [];
  stops.forEach((p, i) => {
    const q = stops[i - 1];
    if (q && p.y === undefined && q.y === undefined) {
      const parts = Math.ceil(Math.hypot(p.x - q.x, p.z - q.z) / GROUND_STEP);
      for (let k = 1; k < parts; k++) {
        const [x, z] = [q.x + ((p.x - q.x) * k) / parts, q.z + ((p.z - q.z) * k) / parts];
        raw.push([x, terrain.sample(x, z).y, z]);
      }
    }
    raw.push([p.x, p.y ?? terrain.sample(p.x, p.z).y, p.z]);
  });
  const loop = asLoop(raw, options.closed);
  if (loop.points.length < 2) throw new Error('A route needs at least two points.');
  const steps = Math.min(8, Math.max(1, Math.round(options.smoothing ?? 4)));
  const line = smooth(loop.points, loop.closed, steps);
  const { closed } = loop;
  const n = line.length;
  const left = leftOf(line, closed);
  const run = fractions(line, closed);
  // colour by where the road is in the whole area, so the same height has the same colour everywhere
  const [low, high] = (options.heightRange ?? [terrain.heights.minM, terrain.heights.maxM]).map((m) => terrain.heightToY(m));
  const range = high! - low! || 1;
  const ratio = line.map((p) => Math.min(1, Math.max(0, (p[1] - low!) / range)));
  const length = line.reduce((sum, p, i) => (i + 1 < n || closed ? sum + Math.hypot(line[(i + 1) % n]![0] - p[0], line[(i + 1) % n]![2] - p[2]) : sum), 0);
  const style = options.style ?? 'raised';
  const glow = options.glow ?? 'none';
  // the cross-section was drawn for a band 1.8 wide
  const scale = (options.width ?? 1.8) / 1.8;

  const object = new THREE.Group();
  const disposables: { dispose(): void }[] = [];
  const materials: THREE.ShaderMaterial[] = [];
  const painters: (() => void)[] = [];

  const onTop = options.onTop ?? true;
  const ground = line.map((p) => ({ x: p[0], z: p[2] }));
  if (closed) ground.push(ground[0]!);
  const shared = shadows.get(terrain) ?? new Set();
  shadows.set(terrain, shared.add(ground));
  terrain.update({ lines: [...shared], overlayOnTop: onTop });

  // light and curtains stay inside the block: nothing below its floor or past its sides
  const { width: blockWidth, depth: blockDepth, floorY } = terrain.size;
  const inBlock = (x: number, y: number, z: number): [number, number, number] => [
    Math.min(blockWidth / 2, Math.max(-blockWidth / 2, x)),
    Math.max(floorY + 0.05, y),
    Math.min(blockDepth / 2, Math.max(-blockDepth / 2, z)),
  ];

  const face = (
    a: Ring,
    b: Ring,
    role: Role,
    level: number,
    extra: { mode?: 0 | 1 | 2 | 3; across?: [number, number]; slope?: number; levels?: [number, number]; gloss?: boolean; light?: boolean; fill?: boolean } = {},
  ): void => {
    const count = closed ? n + 1 : n;
    const positions = new Float32Array(count * 6);
    const along = new Float32Array(count * 2);
    const across = new Float32Array(count * 2);
    const rise = new Float32Array(count * 2);
    const sideDir = new Float32Array(count * 4);
    for (let k = 0; k < count; k++) {
      const i = k % n;
      const [x, y, z] = line[i];
      const [lx, lz] = left[i];
      [a, b].forEach((ring, end) => {
        positions.set(inBlock(x + lx * ring.side * scale, y + ring.y * scale, z + lz * ring.side * scale), k * 6 + end * 3);
      });
      along.fill(k === n ? 1 : run[i], k * 2, k * 2 + 2);
      across.set(extra.across ?? [0, 0], k * 2);
      rise.fill(ratio[i], k * 2, k * 2 + 2);
      sideDir.set([lx, lz, lx, lz], k * 4);
    }
    const index: number[] = [];
    for (let k = 0; k + 1 < count; k++) {
      const o = k * 2;
      index.push(o, o + 1, o + 2, o + 1, o + 3, o + 2);
    }
    add(positions, along, across, rise, sideDir, index, (k) => Math.floor(k / 2), role, level, extra);
  };

  /** One mesh from its points. `at` gives the point of the line that a vertex belongs to. */
  const add = (
    positions: Float32Array,
    along: Float32Array,
    across: Float32Array,
    rise: Float32Array,
    sideDir: Float32Array,
    index: number[],
    at: (vertex: number) => number,
    role: Role,
    level: number,
    extra: { mode?: 0 | 1 | 2 | 3; slope?: number; levels?: [number, number]; gloss?: boolean; light?: boolean; fill?: boolean },
  ): void => {
    const vertices = along.length;
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geometry.setAttribute('along', new THREE.BufferAttribute(along, 1));
    geometry.setAttribute('across', new THREE.BufferAttribute(across, 1));
    geometry.setAttribute('rise', new THREE.BufferAttribute(rise, 1));
    geometry.setAttribute('sideDir', new THREE.BufferAttribute(sideDir, 2));
    const tint = new THREE.BufferAttribute(new Float32Array(vertices * 3), 3);
    geometry.setAttribute('tint', tint);
    geometry.setIndex(index);
    const mode = extra.mode ?? 0;
    const material = new THREE.ShaderMaterial({
      vertexShader: VERTEX,
      fragmentShader: FRAGMENT,
      side: THREE.DoubleSide,
      fog: true,
      transparent: mode === 2,
      depthWrite: mode !== 2,
      uniforms: {
        ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog),
        uMode: { value: mode },
        uSlope: { value: extra.slope ?? 0 },
        uRepeat: { value: Math.max(1, Math.round(length / (3.2 * scale))) },
        uStart: { value: 0 },
        uDraw: { value: 1 },
        uLight: { value: -1 },
        uGloss: { value: extra.gloss ? 1 : 0 },
        uStrength: { value: options.glowStrength ?? 1 },
        uMerge: { value: extra.fill && onTop ? 1 : 0 },
        uOrder: { value: options.order ?? 0 },
      },
    });
    disposables.push(geometry, material);
    materials.push(material);
    painters.push(() => {
      const { theme, background } = terrain;
      const stops = options.colors ? stopsOf(options.colors) : (theme.route ?? ROUTE_STOPS);
      const edge = options.edge || {};
      const ink = edge.color === undefined ? PEARL_INK : new THREE.Color(edge.color as THREE.Color);
      // the deep shade leans to the darker of the page and a dark ink
      const light = background.getHSL({ h: 0, s: 0, l: 0 }).l > 0.5;
      const dark = light ? new THREE.Color('#12171a') : background;
      const outline = new THREE.Color(light ? '#12171a' : '#f4f6f7');
      const grey = background.clone().lerp(new THREE.Color(light ? '#12171a' : '#e8edf0'), light ? 0.7 : 0.2);
      // light adds up on a dark page; on a light one it would wash out
      if (extra.light) material.blending = light ? THREE.NormalBlending : THREE.AdditiveBlending;
      for (let v = 0; v < vertices; v++) {
        const surface = colorAt(stops, ratio[at(v) % n]!);
        const color =
          role === 'surface'
            ? surface
            : role === 'side'
              ? surface.lerp(grey, 0.25)
              : role === 'ink'
                ? ink.clone()
                : role === 'case'
                  ? outline.clone()
                  : surface.lerp(dark, 0.82);
        const [first, second] = extra.levels ?? [1, 1];
        color.multiplyScalar(level);
        const shade = v % 2 === 0 ? first : second;
        tint.setXYZ(v, color.r * shade, color.g * shade, color.b * shade);
      }
      tint.needsUpdate = true;
    });
    const mesh = new THREE.Mesh(geometry, material);
    const glows = mode === 2;
    // as on a map: every edge first, then every fill over them, so crossings join cleanly
    const fill = extra.fill === true && onTop;
    mesh.renderOrder = (glows ? 2 : fill ? 1 : 0) + (options.order ?? 0) * 0.001;
    object.add(mesh);
  };

  /** The same face on both sides of the line; the right one a little darker. */
  const mirrored = (a: Ring, b: Ring, role: Role, level: number, slope?: boolean, mode: 0 | 1 = 0): void => {
    for (const sign of [1, -1]) {
      face({ side: a.side * sign, y: a.y }, { side: b.side * sign, y: b.y }, role, sign > 0 ? level : level * 0.78, {
        mode,
        ...(slope ? { slope: sign, across: [-1, 1] as [number, number] } : {}),
      });
    }
  };

  const band = (half: number, y: number, mode: 0 | 3 = 0): void =>
    face({ side: half, y }, { side: -half, y }, 'surface', 1, { mode, gloss: true, across: [1, -1], fill: true });

  /** Round ends, so a road that starts on another one joins it. */
  const caps = (radius: number, y: number, role: Role, extra: { gloss?: boolean; fill?: boolean }): void => {
    if (closed) return;
    for (const i of [0, n - 1]) {
      const [x, height, z] = line[i]!;
      const around = 24;
      const positions = new Float32Array((around + 1) * 3);
      const across = new Float32Array(around + 1);
      positions.set(inBlock(x, height + y * scale, z));
      const index: number[] = [];
      for (let k = 0; k < around; k++) {
        const angle = (k / around) * Math.PI * 2;
        const [dx, dz] = [Math.cos(angle) * radius, Math.sin(angle) * radius];
        positions.set(inBlock(x + dx * scale, height + y * scale, z + dz * scale), (k + 1) * 3);
        across[k + 1] = 1;
        index.push(0, k + 1, ((k + 1) % around) + 1);
      }
      const along = new Float32Array(around + 1).fill(run[i]!);
      const rise = new Float32Array(around + 1).fill(ratio[i]!);
      add(positions, along, across, rise, new Float32Array((around + 1) * 2), index, () => i, role, 1, extra);
    }
  };
  if (style === 'raised') {
      face({ side: 0.9, y: 0.35 }, { side: -0.9, y: 0.35 }, 'surface', 1, { fill: true, across: [1, -1] });
      caps(0.9, 0.35, 'surface', { fill: true });
      if (options.edge !== false) caps(1.2, 0.33, 'deep', {});
      mirrored({ side: 0.9, y: 0.35 }, { side: 0.9, y: -0.35 }, 'surface', 0.4);
      face({ side: 0.9, y: -0.35 }, { side: -0.9, y: -0.35 }, 'side', 0.42);
      if (options.edge !== false) {
        const pearl = options.edge?.finish !== 'matte';
        mirrored({ side: 0.9, y: 0.35 }, { side: 1.1, y: 0.36 }, 'deep', 1);
        mirrored({ side: 1.1, y: 0.36 }, { side: 1.7, y: -0.3 }, pearl ? 'ink' : 'deep', 1, pearl, pearl ? 1 : 0);
        mirrored({ side: 1.7, y: -0.3 }, { side: 1.7, y: -0.5 }, 'deep', 0.6);
        mirrored({ side: 1.7, y: -0.5 }, { side: 0.9, y: -0.5 }, 'deep', 0.45);
      }
  } else if (style === 'flat') {
    band(0.9, 0.12);
    caps(0.9, 0.12, 'surface', { gloss: true, fill: true });
  } else if (style === 'casing') {
    band(0.8, 0.14);
    caps(0.8, 0.14, 'surface', { gloss: true, fill: true });
    caps(1.3, 0.13, 'case', {});
    mirrored({ side: 0.8, y: 0.13 }, { side: 1.3, y: 0.13 }, 'case', 1);
  } else if (style === 'dashed') {
    band(0.55, 0.14, 3);
  } else if (style === 'line') {
    band(0.32, 0.16);
    caps(0.32, 0.16, 'surface', { gloss: true, fill: true });
  } else {
    // a pipe: flat facets round the section, each end lit by how much it faces up and to one side
    const facets = 14;
    const at = (i: number): Ring => ({ side: 0.8 * Math.cos((i / facets) * Math.PI * 2), y: 0.55 + 0.8 * Math.sin((i / facets) * Math.PI * 2) });
    const lit = (i: number): number => 0.3 + 0.8 * Math.max(0, 0.42 * Math.cos((i / facets) * Math.PI * 2) + 0.9 * Math.sin((i / facets) * Math.PI * 2));
    for (let i = 0; i < facets; i++) face(at(i), at(i + 1), 'surface', 1, { levels: [lit(i), lit(i + 1)] });
  }

  if (glow === 'curtain') {
    face({ side: 0, y: style === 'raised' ? -0.35 : 0.1 }, { side: 0, y: -9 }, 'side', 1.3, { mode: 2, across: [1, 0] });
  } else if (glow === 'rise') {
    face({ side: 0, y: 0.3 }, { side: 0, y: 7 }, 'surface', 1, { mode: 2, across: [1, 0], light: true });
  }

  const recolor = (): void => painters.forEach((paint) => paint());
  recolor();
  terrain.object.add(object);

  const set = (name: 'uDraw' | 'uLight' | 'uStrength', value: number): void => {
    for (const m of materials) m.uniforms[name].value = value;
  };

  return {
    object,
    setDraw: (amount) => set('uDraw', Math.min(1, Math.max(0, amount))),
    setLight: (height) => set('uLight', height ?? -1),
    setGlowStrength: (strength) => set('uStrength', Math.max(0, strength)),
    recolor,
    dispose() {
      terrain.object.remove(object);
      for (const item of disposables) item.dispose();
      shared.delete(ground);
      terrain.update({ lines: [...shared], overlayOnTop: onTop && shared.size > 0 });
    },
  };
}
