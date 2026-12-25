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

export interface RouteOptions {
  /** Is it a loop? Default: yes when the last point repeats the first. */
  closed?: boolean;
  /** Width of the coloured band in scene units (the area is 100 wide). Default 1.8. */
  width?: number;
  /** Colours from the lowest point to the highest. Default: the theme's `route`, else blue, amber, red. */
  colors?: readonly ColorValue[] | readonly ThemeStop[];
  /** The dark edge beside the band. `false` leaves it out. Default: black pearl. */
  edge?: false | { color?: ColorValue; finish?: 'pearl' | 'matte' };
  /** A see-through curtain under the band. Default true. */
  curtain?: boolean;
  /** A chequered line, `true` at the first point or 0 to 1 along the route. Default false. */
  startLine?: boolean | number;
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
  /** Read the theme again, after `terrain.update({ theme })`. */
  recolor(): void;
  dispose(): void;
}

/** `side` is the height colour softened with grey, which gives the curtain its milky light. */
type Role = 'surface' | 'side' | 'deep' | 'ink';

interface Ring {
  side: number;
  y: number;
}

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
  const raw: Vec3[] =
    'type' in route
      ? coordinatesOf(route).map(([lon, lat, m]) => {
          const p = terrain.project(lat, lon);
          return [p.x, m === undefined ? p.y : terrain.heightToY(m), p.z];
        })
      : route.map((p) => [p.x, p.heightM === undefined ? terrain.sample(p.x, p.z).y : terrain.heightToY(p.heightM), p.z]);
  const loop = asLoop(raw, options.closed);
  if (loop.points.length < 2) throw new Error('A route needs at least two points.');
  const steps = Math.min(8, Math.max(1, Math.round(options.smoothing ?? 4)));
  const line = smooth(loop.points, loop.closed, steps);
  const { closed } = loop;
  const n = line.length;
  const left = leftOf(line, closed);
  const run = fractions(line, closed);
  const low = line.reduce((a, p) => Math.min(a, p[1]), Infinity);
  const range = line.reduce((a, p) => Math.max(a, p[1]), -Infinity) - low || 1;
  const ratio = line.map((p) => (p[1] - low) / range);
  // the cross-section was drawn for a band 1.8 wide
  const scale = (options.width ?? 1.8) / 1.8;

  const object = new THREE.Group();
  const disposables: { dispose(): void }[] = [];
  const materials: THREE.ShaderMaterial[] = [];
  const painters: (() => void)[] = [];

  const onTop = options.onTop ?? true;
  terrain.update({ line: line.map((p) => ({ x: p[0], z: p[2] })), overlayOnTop: onTop });

  const face = (
    a: Ring,
    b: Ring,
    role: Role,
    level: number,
    extra: { mode?: 0 | 1 | 2; across?: [number, number]; slope?: number } = {},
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
        positions.set([x + lx * ring.side * scale, y + ring.y * scale, z + lz * ring.side * scale], k * 6 + end * 3);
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
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geometry.setAttribute('along', new THREE.BufferAttribute(along, 1));
    geometry.setAttribute('across', new THREE.BufferAttribute(across, 1));
    geometry.setAttribute('rise', new THREE.BufferAttribute(rise, 1));
    geometry.setAttribute('sideDir', new THREE.BufferAttribute(sideDir, 2));
    const tint = new THREE.BufferAttribute(new Float32Array(count * 6), 3);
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
        uStart: { value: typeof options.startLine === 'number' ? options.startLine : 0 },
        uDraw: { value: 1 },
        uLight: { value: -1 },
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
      const grey = background.clone().lerp(new THREE.Color(light ? '#12171a' : '#e8edf0'), light ? 0.7 : 0.2);
      for (let k = 0; k < count; k++) {
        const surface = colorAt(stops, ratio[k % n]);
        const color =
          role === 'surface' ? surface : role === 'side' ? surface.lerp(grey, 0.25) : role === 'ink' ? ink.clone() : surface.lerp(dark, 0.82);
        color.multiplyScalar(level);
        tint.setXYZ(k * 2, color.r, color.g, color.b);
        tint.setXYZ(k * 2 + 1, color.r, color.g, color.b);
      }
      tint.needsUpdate = true;
    });
    const mesh = new THREE.Mesh(geometry, material);
    mesh.renderOrder = mode === 2 ? 2 : 0;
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

  face({ side: 0.9, y: 0.35 }, { side: -0.9, y: 0.35 }, 'surface', 1);
  mirrored({ side: 0.9, y: 0.35 }, { side: 0.9, y: -0.35 }, 'surface', 0.4);
  face({ side: 0.9, y: -0.35 }, { side: -0.9, y: -0.35 }, 'side', 0.42);
  if (options.edge !== false) {
    const pearl = options.edge?.finish !== 'matte';
    mirrored({ side: 0.9, y: 0.35 }, { side: 1.1, y: 0.36 }, 'deep', 1);
    mirrored({ side: 1.1, y: 0.36 }, { side: 1.7, y: -0.3 }, pearl ? 'ink' : 'deep', 1, pearl, pearl ? 1 : 0);
    mirrored({ side: 1.7, y: -0.3 }, { side: 1.7, y: -0.5 }, 'deep', 0.6);
    mirrored({ side: 1.7, y: -0.5 }, { side: 0.9, y: -0.5 }, 'deep', 0.45);
  }
  if (options.curtain !== false) {
    face({ side: 0, y: -0.35 }, { side: 0, y: -9 }, 'side', 1.3, { mode: 2, across: [1, 0] });
  }

  if (options.startLine !== undefined && options.startLine !== false) {
    const at = options.startLine === true ? 0 : options.startLine;
    let i = run.findIndex((f) => f >= at);
    if (i < 0) i = n - 1;
    const [x, y, z] = line[i];
    const unit = Math.hypot(left[i][0], left[i][1]) || 1;
    const [lx, lz] = [left[i][0] / unit, left[i][1] / unit];
    const [fx, fz] = [-lz, lx];
    // 8 squares across and 2 along
    const squares: [number[], number[]] = [[], []];
    for (let a = 0; a < 8; a++) {
      for (let b = 0; b < 2; b++) {
        const corner = (da: number, db: number): number[] => {
          const s = (-1.75 + (a + da) * 0.4375) * scale;
          const f = (-0.5 + (b + db) * 0.5) * scale;
          return [x + lx * s + fx * f, y + 0.43 * scale, z + lz * s + fz * f];
        };
        squares[(a + b) % 2].push(...corner(0, 0), ...corner(1, 0), ...corner(0, 1), ...corner(0, 1), ...corner(1, 0), ...corner(1, 1));
      }
    }
    squares.forEach((points, k) => {
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute('position', new THREE.Float32BufferAttribute(points, 3));
      const material = new THREE.MeshBasicMaterial({ color: k === 0 ? '#0b0d0f' : '#ffffff', side: THREE.DoubleSide });
      disposables.push(geometry, material);
      const mesh = new THREE.Mesh(geometry, material);
      mesh.renderOrder = 1;
      object.add(mesh);
    });
  }

  const recolor = (): void => painters.forEach((paint) => paint());
  recolor();
  terrain.object.add(object);

  const set = (name: 'uDraw' | 'uLight', value: number): void => {
    for (const m of materials) m.uniforms[name].value = value;
  };

  return {
    object,
    setDraw: (amount) => set('uDraw', Math.min(1, Math.max(0, amount))),
    setLight: (height) => set('uLight', height ?? -1),
    recolor,
    dispose() {
      terrain.object.remove(object);
      for (const item of disposables) item.dispose();
      terrain.update({ line: [], overlayOnTop: false });
    },
  };
}
