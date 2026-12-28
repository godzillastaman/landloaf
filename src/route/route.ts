/**
 * A route on the terrain: a band coloured by height, with a dark pearl edge and, if asked, light.
 */
import * as THREE from 'three';
import type { TerrainHandle } from '../viewer/terrain.js';
import { type ColorValue, type ThemeStop, ROUTE_STOPS } from '../viewer/themes.js';
import { mixVivid } from './color.js';
import { type RouteGeoJSON, type RoutePoint, type Vec3, asLoop, coordinatesOf, fractions, leftOf, smooth } from './path.js';
import { FRAGMENT, VERTEX } from './shader.js';
import { STANDARD_WIDTH, autoWidth } from './width.js';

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

/**
 * Movement on a route: `flow` lights run along it, `comet` one light with a tail, `pulse` all of it
 * brightens and dims, `climb` a light goes from the lowest point to the highest, `draw` it appears
 * once from its start, `dot` a point travels along it.
 */
export type RouteEffectType = 'flow' | 'comet' | 'pulse' | 'climb' | 'draw' | 'dot';

export interface RouteEffect {
  type: RouteEffectType;
  /** Colour of the light. Default white. */
  color?: ColorValue;
  /** 1 is the usual speed, 2 twice as fast. */
  speed?: number;
}

export interface RouteOptions {
  /** Default: none. Stays still for people who ask their system for less motion. */
  effect?: RouteEffectType | RouteEffect;
  /** Width in CSS pixels, the same at any distance. Only for the `line` style; `width` is then not used. */
  widthPx?: number;
  /** A bar across the start and the end; a loop gets one, at its start. Default false. */
  ends?: boolean | { color?: ColorValue };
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
  /**
   * Width of the coloured band in scene units (the area is 100 wide). Default 1.8. `'auto'` makes the
   * band narrower, down to 0.6, when the road winds so much that its bends would run together.
   */
  width?: number | 'auto';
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
  /** Change the movement; `null` stops it. */
  setEffect(effect: RouteEffectType | RouteEffect | null): void;
  /** Hold the movement at a moment, in seconds, for recording. `null` lets the clock run again. */
  setTime(seconds: number | null): void;
  /** The middle of the route in the terrain's space, smoothed: `[x, y, z]` each. */
  readonly points: readonly (readonly [number, number, number])[];
  readonly closed: boolean;
  /** The width of the band, also when `'auto'` picked it. */
  readonly width: number;
  /** The place at a share of the way, 0 (start) to 1 (end). */
  pointAt(along: number): THREE.Vector3;
  /** Where the lowest and the highest point are, as a share of the way. */
  readonly lowest: number;
  readonly highest: number;
  /** A plain ribbon with `uv` (along, across) for your own material. You add it and dispose of it. */
  ribbon(width?: number, lift?: number): THREE.BufferGeometry;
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
const shadows = new WeakMap<TerrainHandle, Map<{ x: number; z: number }[], boolean>>();
let held: TerrainHandle | null = null;

function sync(terrain: TerrainHandle): void {
  if (held === terrain) return;
  const shared = shadows.get(terrain) ?? new Map<{ x: number; z: number }[], boolean>();
  terrain.update({ lines: [...shared.keys()], overlayOnTop: [...shared.values()].includes(true) });
}

/** Adds or removes many routes, and touches the terrain once at the end. */
export function together<T>(terrain: TerrainHandle, work: () => T): T {
  if (held !== null) return work();
  held = terrain;
  try {
    return work();
  } finally {
    held = null;
    sync(terrain);
  }
}

const EFFECTS: Record<RouteEffectType, number> = { flow: 1, comet: 2, pulse: 3, climb: 4, draw: 5, dot: 6 };
/** Seconds that a comet, a dot or the drawing takes from start to end. */
const TRIP = 6;

const lessMotion = (): boolean => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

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
  const onTop = options.onTop ?? true;
  const width = options.width === 'auto' ? autoWidth([{ points: stops, closed }]) : (options.width ?? STANDARD_WIDTH);
  if (!onTop && stops.every((p) => p.y === undefined)) {
    // hills may hide this road, so the slope beside it must not cover its edge: lift it over the ground it spans
    const half = (1.7 * width) / STANDARD_WIDTH;
    const over = line.map((p, i) => {
      const next = line[i + 1 < n ? i + 1 : closed ? 0 : i]!;
      const [l, m] = [left[i]!, left[i + 1 < n ? i + 1 : closed ? 0 : i]!];
      let top = p[1];
      // the whole stretch up to the next point, not only its corners
      for (const t of [0, 0.25, 0.5, 0.75]) {
        for (let s = -1; s <= 1; s += 0.2) {
          const x = p[0] + (next[0] - p[0]) * t + (l[0] + (m[0] - l[0]) * t) * half * s;
          const z = p[2] + (next[2] - p[2]) * t + (l[1] + (m[1] - l[1]) * t) * half * s;
          top = Math.max(top, terrain.sample(x, z).y);
        }
      }
      return top;
    });
    line.forEach((p, i) => {
      const before = over[i > 0 ? i - 1 : closed ? n - 1 : i]!;
      // both ends of a stretch clear the ground of all of it
      p[1] = Math.max(before, over[i]!) + 0.05;
    });
  }
  const run = fractions(line, closed);
  // colour by where the road is in the whole area, so the same height has the same colour everywhere
  const [low, high] = (options.heightRange ?? [terrain.heights.minM, terrain.heights.maxM]).map((m) => terrain.heightToY(m));
  const range = high! - low! || 1;
  const ratio = line.map((p) => Math.min(1, Math.max(0, (p[1] - low!) / range)));
  const length = line.reduce((sum, p, i) => (i + 1 < n || closed ? sum + Math.hypot(line[(i + 1) % n]![0] - p[0], line[(i + 1) % n]![2] - p[2]) : sum), 0);
  const style = options.style ?? 'raised';
  const glow = options.glow ?? 'none';
  // the cross-section was drawn for a band 1.8 wide
  const scale = width / STANDARD_WIDTH;

  const lowestAt = line.reduce((best, p, i) => (p[1] < line[best]![1] ? i : best), 0);
  const highestAt = line.reduce((best, p, i) => (p[1] > line[best]![1] ? i : best), 0);
  const pointAt = (along: number): THREE.Vector3 => {
    const t = Math.min(1, Math.max(0, along));
    const next = run.findIndex((r) => r > t);
    const i = next < 0 ? n - 1 : Math.max(0, next - 1);
    const j = next < 0 ? (closed ? 0 : n - 1) : next;
    const end = next < 0 ? 1 : run[next]!;
    const share = i === j || end <= run[i]! ? 0 : (t - run[i]!) / (end - run[i]!);
    return new THREE.Vector3(...line[i]!).lerp(new THREE.Vector3(...line[j]!), share);
  };

  // the clock runs while the route is being drawn, whoever draws it, so no loop of its own is needed
  let effect: RouteEffect | null = null;
  let drawn = 1;
  let startedAt: number | null = null;
  let heldAt: number | null = null;
  let dot: THREE.Mesh<THREE.SphereGeometry, THREE.MeshBasicMaterial> | null = null;
  /** Seconds since the effect began, or null when nothing should move. */
  const clock = (): number | null => {
    if (!effect) return null;
    if (heldAt !== null) return heldAt * (effect.speed ?? 1);
    if (lessMotion()) return null;
    startedAt ??= performance.now();
    return ((performance.now() - startedAt) / 1000) * (effect.speed ?? 1);
  };
  const tick = (material: THREE.ShaderMaterial): void => {
    const time = clock();
    const kind = effect && time !== null ? EFFECTS[effect.type] : 0;
    const { uniforms } = material;
    if (kind === 0 && uniforms.uEffect!.value === 0) return;
    uniforms.uEffect!.value = kind;
    uniforms.uTime!.value = time ?? 0;
    uniforms.uDraw!.value = kind === EFFECTS.draw ? Math.min(drawn, time! / TRIP) : drawn;
    material.uniformsNeedUpdate = true;
  };

  const object = new THREE.Group();
  const disposables: { dispose(): void }[] = [];
  const materials: THREE.ShaderMaterial[] = [];
  const painters: (() => void)[] = [];

  const ground = line.map((p) => ({ x: p[0], z: p[2] }));
  if (closed) ground.push(ground[0]!);
  const shared = shadows.get(terrain) ?? new Map<{ x: number; z: number }[], boolean>();
  shadows.set(terrain, shared.set(ground, onTop));
  sync(terrain);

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
    extra: { mode?: 0 | 1 | 2 | 3; slope?: number; levels?: [number, number]; gloss?: boolean; light?: boolean; fill?: boolean; ahead?: Float32Array },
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
    if (extra.ahead) geometry.setAttribute('ahead', new THREE.BufferAttribute(extra.ahead, 3));
    const mode = extra.mode ?? 0;
    const material = new THREE.ShaderMaterial({
      vertexShader: VERTEX,
      fragmentShader: FRAGMENT,
      side: THREE.DoubleSide,
      fog: true,
      transparent: mode === 2,
      depthWrite: mode !== 2,
      ...(extra.ahead ? { defines: { PIXELS: 1 } } : {}),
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
        uEffect: { value: 0 },
        uEffectColor: { value: new THREE.Color(1, 1, 1) },
        uTime: { value: 0 },
        uLoop: { value: closed ? 1 : 0 },
        // edges and outlines keep their colour under a passing light
        uLit: { value: role === 'surface' || role === 'side' ? 1 : 0 },
        uRise: { value: new THREE.Vector2(ratio[lowestAt]!, Math.max(ratio[highestAt]! - ratio[lowestAt]!, 1e-3)) },
        uHalfPx: { value: 0 },
        uViewport: { value: new THREE.Vector2(1, 1) },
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
    if (extra.ahead) mesh.frustumCulled = false;
    mesh.onBeforeRender = (renderer) => {
      tick(material);
      if (!extra.ahead) return;
      renderer.getDrawingBufferSize(material.uniforms.uViewport!.value as THREE.Vector2);
      material.uniforms.uHalfPx!.value = (options.widthPx! * renderer.getPixelRatio()) / 2;
      material.uniformsNeedUpdate = true;
    };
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
  } else if (style === 'line' && options.widthPx !== undefined) {
    const count = closed ? n + 1 : n;
    const ribbon = {
      positions: new Float32Array(count * 6), along: new Float32Array(count * 2), across: new Float32Array(count * 2),
      rise: new Float32Array(count * 2), ahead: new Float32Array(count * 6),
    };
    const index: number[] = [];
    for (let k = 0; k < count; k++) {
      const i = k % n;
      const [x, y, z] = line[i]!;
      const before = line[closed ? (i + n - 1) % n : Math.max(0, i - 1)]!;
      const after = line[closed ? (i + 1) % n : Math.min(n - 1, i + 1)]!;
      const ahead = new THREE.Vector3(after[0] - before[0], after[1] - before[1], after[2] - before[2]).normalize().toArray();
      for (const end of [0, 1]) {
        ribbon.positions.set(inBlock(x, y + 0.16, z), k * 6 + end * 3);
        ribbon.ahead.set(ahead, k * 6 + end * 3);
      }
      ribbon.along.fill(k === n ? 1 : run[i]!, k * 2, k * 2 + 2);
      ribbon.across.set([1, -1], k * 2);
      ribbon.rise.fill(ratio[i]!, k * 2, k * 2 + 2);
      if (k + 1 < count) index.push(k * 2, k * 2 + 1, k * 2 + 2, k * 2 + 1, k * 2 + 3, k * 2 + 2);
    }
    add(ribbon.positions, ribbon.along, ribbon.across, ribbon.rise, new Float32Array(count * 4), index, (v) => Math.floor(v / 2), 'surface', 1, { ahead: ribbon.ahead });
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

  if (options.ends) {
    const color = typeof options.ends === 'object' ? options.ends.color : undefined;
    for (const i of closed ? [0] : [0, n - 1]) {
      const [x, y, z] = line[i]!;
      const [lx, lz] = left[i]!;
      const side = Math.hypot(lx, lz);
      // wider than the widest edge, and as long along the road as a third of the band
      const [sx, sz, ax, az] = [(lx / side) * 1.9 * scale, (lz / side) * 1.9 * scale, (-lz / side) * 0.3 * scale, (lx / side) * 0.3 * scale];
      const positions = new Float32Array(12);
      [[1, 1], [-1, 1], [1, -1], [-1, -1]].forEach(([s, a], v) => {
        positions.set(inBlock(x + sx * s! + ax * a!, y + 0.45 * scale, z + sz * s! + az * a!), v * 3);
      });
      const bar = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshBasicMaterial({ side: THREE.DoubleSide, depthTest: !onTop, transparent: true }));
      bar.geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
      bar.geometry.setIndex([0, 1, 2, 1, 3, 2]);
      bar.renderOrder = 1.5 + (options.order ?? 0) * 0.001;
      disposables.push(bar.geometry, bar.material);
      painters.push(() => {
        const light = terrain.background.getHSL({ h: 0, s: 0, l: 0 }).l > 0.5;
        bar.material.color.set((color ?? (light ? '#12171a' : '#f4f6f7')) as THREE.Color);
      });
      object.add(bar);
    }
  }

  const recolor = (): void => painters.forEach((paint) => paint());
  recolor();
  terrain.object.add(object);

  const setEffect = (next: RouteEffectType | RouteEffect | null): void => {
    effect = typeof next === 'string' ? { type: next } : next;
    if (effect && !(effect.type in EFFECTS)) throw new Error(`effect must be one of: ${Object.keys(EFFECTS).join(', ')}.`);
    startedAt = null;
    const color = new THREE.Color((effect?.color ?? '#ffffff') as THREE.Color);
    for (const m of materials) (m.uniforms.uEffectColor!.value as THREE.Color).copy(color);
    if (effect?.type === 'dot' && !dot) {
      dot = new THREE.Mesh(new THREE.SphereGeometry(1.15 * scale, 20, 14), new THREE.MeshBasicMaterial({ transparent: true, depthTest: !onTop }));
      dot.renderOrder = 1.6 + (options.order ?? 0) * 0.001;
      dot.frustumCulled = false;
      const moving = dot;
      dot.onBeforeRender = () => {
        const time = clock();
        // without motion the point waits at the start
        const along = time === null ? 0 : closed ? (time / TRIP) % 1 : Math.min(1, (time / TRIP) % 1.15);
        moving.position.copy(pointAt(along));
        moving.position.y += 0.5 * scale;
        moving.updateMatrixWorld();
      };
      disposables.push(dot.geometry, dot.material);
      object.add(dot);
    }
    if (dot) {
      dot.visible = effect?.type === 'dot';
      dot.material.color.copy(color);
    }
  };
  if (options.effect) setEffect(options.effect);

  const set = (name: 'uDraw' | 'uLight' | 'uStrength', value: number): void => {
    for (const m of materials) m.uniforms[name].value = value;
  };

  return {
    object,
    setDraw(amount) {
      drawn = Math.min(1, Math.max(0, amount));
      set('uDraw', drawn);
    },
    setLight: (height) => set('uLight', height ?? -1),
    setGlowStrength: (strength) => set('uStrength', Math.max(0, strength)),
    setEffect,
    setTime(seconds) {
      heldAt = seconds;
    },
    points: line,
    closed,
    width,
    pointAt,
    lowest: run[lowestAt]!,
    highest: run[highestAt]!,
    ribbon(ribbonWidth = width, lift = 0.5) {
      const count = closed ? n + 1 : n;
      const positions = new Float32Array(count * 6);
      const uv = new Float32Array(count * 4);
      const index: number[] = [];
      for (let k = 0; k < count; k++) {
        const [x, y, z] = line[k % n]!;
        const [lx, lz] = left[k % n]!;
        const half = ribbonWidth / 2;
        positions.set([x + lx * half, y + lift, z + lz * half, x - lx * half, y + lift, z - lz * half], k * 6);
        uv.set([k === n ? 1 : run[k]!, 0, k === n ? 1 : run[k]!, 1], k * 4);
        if (k + 1 < count) index.push(k * 2, k * 2 + 1, k * 2 + 2, k * 2 + 1, k * 2 + 3, k * 2 + 2);
      }
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
      geometry.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
      geometry.setIndex(index);
      geometry.computeVertexNormals();
      return geometry;
    },
    recolor,
    dispose() {
      terrain.object.remove(object);
      for (const item of disposables) item.dispose();
      shared.delete(ground);
      sync(terrain);
    },
  };
}
