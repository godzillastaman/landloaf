import { Color } from 'three';
import type { GeologyClass } from '../types.js';

/** A hex string such as `#ffb400`, or a three.js `Color`. */
export type ColorValue = string | Color;

/** One colour stop. `at` runs from 0 to 1 along the ramp. */
export interface ThemeStop {
  at: number;
  color: ColorValue;
}

export interface Theme {
  id: string;
  label: string;
  /** Page colour behind the terrain. The terrain also fades towards it. */
  background: ColorValue;
  /** Colour of the ground before the height ramp is mixed in. */
  ground: ColorValue;
  /** How much of the height ramp shows over `ground`, 0 to 1. */
  tint: number;
  /** From the zero height (0) up to the top of the ramp (1). Up to 8 stops. */
  above: readonly ThemeStop[];
  /** From the lowest point (0) up to the water line (1). Only used where there is water. */
  below: readonly ThemeStop[];
  water: ColorValue;
  lines: {
    /** A colour, `'ramp'` (the height colour) or `'shade'` (a darker shade of the ground). */
    color: ColorValue | 'ramp' | 'shade';
    opacity: number;
    majorOpacity: number;
  };
  /** The sides of the block. */
  side: ColorValue;
  /** Colours of a route from its lowest point (0) to its highest (1). Default: blue, amber, red. */
  route?: readonly ThemeStop[];
  /** Darkness of the soft shadow under a line, 0 to 1. */
  lineShadow: number;
  /** Darkness of the shadow under the block, 0 to 1. */
  floorShadow: number;
}

export interface SurfaceColors {
  background: ColorValue;
  /** Text colour of the page. Ground, lines and sides are mixed from the two. */
  foreground: ColorValue;
  low: ColorValue;
  mid: ColorValue;
  high: ColorValue;
}

/** `mono` = grey with pale lines, `two` = cool to warm, `three` = cool, middle, warm. */
export type SurfaceMode = 'mono' | 'two' | 'three';

// Mixing ratios for dark and light pages.
const DARK = { ground: 0.08, tint: 0.2, lineOpacity: 0.5, majorOpacity: 0.85, side: 0.1, monoLine: 0.3, shadow: 0.55, floor: 0.5 };
const LIGHT = { ground: 0.05, tint: 0.28, lineOpacity: 0.65, majorOpacity: 0.95, side: 0.16, monoLine: 0.4, shadow: 0.25, floor: 0.16 };

const color = (value: ColorValue): Color => new Color(value as Color);

/**
 * The frosted look: a matte model that takes its colours from your page, so it follows a dark
 * or light design without a second palette.
 */
export function surfaceTheme(colors: SurfaceColors, mode: SurfaceMode = 'mono'): Theme {
  const bg = color(colors.background);
  const fg = color(colors.foreground);
  const light = bg.getHSL({ h: 0, s: 0, l: 0 }).l > 0.5;
  const v = light ? LIGHT : DARK;
  const low = color(colors.low);
  const high = color(colors.high);
  const mid = mode === 'three' ? color(colors.mid) : low.clone().lerp(high, 0.5);
  return {
    id: mode,
    label: light ? 'Paper' : 'Frost',
    background: bg,
    ground: bg.clone().lerp(fg, v.ground),
    tint: mode === 'mono' ? 0 : v.tint,
    above: [
      { at: 0, color: low },
      { at: 0.5, color: mid },
      { at: 1, color: high },
    ],
    below: [
      { at: 0, color: low },
      { at: 1, color: mid },
    ],
    water: low,
    lines: {
      color: mode === 'mono' ? bg.clone().lerp(fg, v.monoLine) : 'ramp',
      opacity: v.lineOpacity,
      majorOpacity: v.majorOpacity,
    },
    side: bg.clone().lerp(fg, v.side),
    lineShadow: v.shadow,
    floorShadow: v.floor,
  };
}

const DARK_PAGE: SurfaceColors = { background: '#0b0d0f', foreground: '#e8edf0', low: '#3b9cff', mid: '#ffb400', high: '#ff4d3d' };
const LIGHT_PAGE: SurfaceColors = { ...DARK_PAGE, background: '#f4f6f7', foreground: '#12171a' };

export type ThemeId = 'frost' | 'paper' | 'signal' | 'shore' | 'canyon' | 'sunset' | 'elevation' | 'rcc' | 'hujiyama' | 'himalaya';

const stops = (list: readonly (readonly [number, string])[]): ThemeStop[] => list.map(([at, c]) => ({ at, color: c }));

/** A full-colour theme: the ramp covers the ground and the lines are a darker shade of it. */
function ramp(id: ThemeId, label: string, above: ThemeStop[], below: ThemeStop[], water: string): Theme {
  return {
    id,
    label,
    background: '#0b0d0f',
    ground: '#9ea6ad',
    tint: 1,
    above,
    below,
    water,
    lines: { color: 'shade', opacity: 0.7, majorOpacity: 0.9 },
    side: '#22272b',
    lineShadow: 0.55,
    floorShadow: 0.5,
  };
}

/** Blue, amber and red, each held over a wide band so the three stay distinct. */
export const ROUTE_STOPS: readonly ThemeStop[] = stops([
  [0, '#3b9cff'],
  [0.24, '#3b9cff'],
  [0.46, '#ffb400'],
  [0.58, '#ffb400'],
  [0.84, '#ff4d3d'],
  [1, '#ff4d3d'],
]);

/** Ramp colours are Tailwind CSS palette values, except `rcc` and the routes. */
export const THEMES: Record<ThemeId, Theme> = {
  frost: { ...surfaceTheme(DARK_PAGE), id: 'frost', label: 'Frost' },
  paper: { ...surfaceTheme(LIGHT_PAGE), id: 'paper', label: 'Paper' },
  signal: { ...surfaceTheme(DARK_PAGE, 'three'), id: 'signal', label: 'Signal' },
  shore: ramp(
    'shore',
    'Shore',
    stops([[0, '#fde68a'], [0.12, '#84cc16'], [0.4, '#3f6212'], [0.75, '#a8a29e'], [1, '#fafaf9']]),
    stops([[0, '#312e81'], [0.6, '#0369a1'], [1, '#2dd4bf']]),
    '#0ea5e9',
  ),
  canyon: ramp(
    'canyon',
    'Canyon',
    stops([[0, '#9c4a2c'], [0.14, '#c8713d'], [0.32, '#e8b272'], [0.5, '#b25a38'], [0.68, '#dc9c66'], [0.82, '#9a8458'], [1, '#5c7044']]),
    stops([[0, '#35203a'], [1, '#64302a']]),
    '#1f6f8b',
  ),
  sunset: ramp(
    'sunset',
    'Sunset',
    stops([[0, '#7c3aed'], [0.18, '#db2777'], [0.41, '#f97316'], [0.68, '#facc15'], [1, '#fff7ed']]),
    stops([[0, '#1e1b4b'], [1, '#7c3aed']]),
    '#4338ca',
  ),
  // low is blue, the middle green, high red
  elevation: {
    ...ramp(
      'elevation',
      'Elevation',
      stops([[0, '#2563eb'], [0.5, '#22c55e'], [1, '#ef4444']]),
      stops([[0, '#172554'], [1, '#2563eb']]),
      '#3b9cff',
    ),
    route: stops([[0, '#2563eb'], [0.5, '#22c55e'], [1, '#ef4444']]),
  },
  // green foot, blue mountain and white cap, as Mount Fuji is usually painted
  hujiyama: ramp(
    'hujiyama',
    'Hujiyama',
    stops([[0, '#3f7d3a'], [0.1, '#6aa84f'], [0.2, '#4f9a86'], [0.3, '#3b7fbf'], [0.42, '#2f5cb3'], [0.55, '#5f8ad8'], [0.68, '#b3cbf0'], [0.8, '#ffffff']]),
    stops([[0, '#0b1026'], [1, '#172554']]),
    '#1d4ed8',
  ),
  // snow mountains: dark rock in the valleys, blue ice, then snow
  himalaya: ramp(
    'himalaya',
    'Himalaya',
    stops([[0, '#4a4038'], [0.2, '#6d6a6c'], [0.36, '#7f93ac'], [0.5, '#b4cbe2'], [0.66, '#e6f0fa'], [1, '#ffffff']]),
    stops([[0, '#0c1a2e'], [1, '#33506e']]),
    '#2f6f9f',
  ),
  // grey ground, so the colours belong to the route: blue, amber, red
  rcc: { ...surfaceTheme(DARK_PAGE), id: 'rcc', label: 'RCC', route: ROUTE_STOPS },
};

export function getTheme(theme: ThemeId | Theme): Theme {
  if (typeof theme !== 'string') return theme;
  const found = THEMES[theme];
  if (!found) throw new Error(`Unknown theme "${theme}". Use one of: ${Object.keys(THEMES).join(', ')}.`);
  return found;
}

/** Side colours for baked geology, after the habit of geological maps. `unknown` keeps the theme's side. */
export const GEOLOGY_COLORS: Record<Exclude<GeologyClass, 'unknown'>, string> = {
  limestone: '#7fa9c4',
  sedimentary: '#c29a5b',
  sediment: '#d8cc8e',
  volcanic: '#9c4f43',
  plutonic: '#c9878a',
  metamorphic: '#7e6798',
  mixed: '#8b8478',
};
