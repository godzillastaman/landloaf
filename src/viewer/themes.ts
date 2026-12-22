/** One colour stop. `at` runs from 0 to 1 along the ramp. */
export interface ThemeStop {
  at: number;
  /** `#rgb` or `#rrggbb`. */
  color: string;
}

export interface Theme {
  id: string;
  label: string;
  /** From the water line (0) up to the highest point (1). With no water, from the lowest point. */
  above: readonly ThemeStop[];
  /** From the lowest point (0) up to the water line (1). Only used where there is water. */
  below: readonly ThemeStop[];
  /** Colour of the water surface. */
  water: string;
  lines: {
    /** `null` draws each line a darker shade of the ground under it. */
    color: string | null;
    opacity: number;
    majorOpacity: number;
  };
}

export type ThemeId = 'shore' | 'canyon' | 'sunset' | 'rcc' | 'mono';

/** Colours are Tailwind CSS palette values. */
export const THEMES: Record<ThemeId, Theme> = {
  shore: {
    id: 'shore',
    label: 'Shore',
    above: [
      { at: 0, color: '#fde68a' },
      { at: 0.12, color: '#84cc16' },
      { at: 0.4, color: '#3f6212' },
      { at: 0.75, color: '#a8a29e' },
      { at: 1, color: '#fafaf9' },
    ],
    below: [
      { at: 0, color: '#312e81' },
      { at: 0.6, color: '#0369a1' },
      { at: 1, color: '#2dd4bf' },
    ],
    water: '#0ea5e9',
    lines: { color: null, opacity: 0.7, majorOpacity: 0.9 },
  },
  canyon: {
    id: 'canyon',
    label: 'Canyon',
    above: [
      { at: 0, color: '#9c4a2c' },
      { at: 0.14, color: '#c8713d' },
      { at: 0.32, color: '#e8b272' },
      { at: 0.5, color: '#b25a38' },
      { at: 0.68, color: '#dc9c66' },
      { at: 0.82, color: '#9a8458' },
      { at: 1, color: '#5c7044' },
    ],
    below: [
      { at: 0, color: '#35203a' },
      { at: 1, color: '#64302a' },
    ],
    water: '#1f6f8b',
    lines: { color: null, opacity: 0.7, majorOpacity: 0.9 },
  },
  sunset: {
    id: 'sunset',
    label: 'Sunset',
    above: [
      { at: 0, color: '#7c3aed' },
      { at: 0.18, color: '#db2777' },
      { at: 0.41, color: '#f97316' },
      { at: 0.68, color: '#facc15' },
      { at: 1, color: '#fff7ed' },
    ],
    below: [
      { at: 0, color: '#1e1b4b' },
      { at: 1, color: '#7c3aed' },
    ],
    water: '#4338ca',
    lines: { color: null, opacity: 0.7, majorOpacity: 0.9 },
  },
  rcc: {
    id: 'rcc',
    label: 'Signal',
    above: [
      { at: 0, color: '#7b45f0' },
      { at: 0.5, color: '#ffb400' },
      { at: 1, color: '#ff4d3d' },
    ],
    below: [
      { at: 0, color: '#3b9cff' },
      { at: 1, color: '#7b45f0' },
    ],
    water: '#5cc8ff',
    lines: { color: null, opacity: 0.7, majorOpacity: 0.9 },
  },
  mono: {
    id: 'mono',
    label: 'Mono',
    above: [
      { at: 0, color: '#5b6268' },
      { at: 1, color: '#a9b0b5' },
    ],
    below: [
      { at: 0, color: '#2f3438' },
      { at: 1, color: '#5b6268' },
    ],
    water: '#2a3238',
    lines: { color: '#ffffff', opacity: 0.5, majorOpacity: 0.85 },
  },
};

export function getTheme(theme: ThemeId | Theme): Theme {
  if (typeof theme !== 'string') return theme;
  const found = THEMES[theme];
  if (!found) throw new Error(`Unknown theme "${theme}". Use one of: ${Object.keys(THEMES).join(', ')}.`);
  return found;
}

/** `#rgb` or `#rrggbb` to [r, g, b], each 0–255. */
export function parseHex(hex: string): [number, number, number] {
  const m = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) throw new Error(`Colour must be #rgb or #rrggbb, got "${hex}".`);
  let h = m[1];
  if (h.length === 3) h = [...h].map((c) => c + c).join('');
  return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
}

/** Blend a ramp into `size` RGBA pixels (straight sRGB blend between stops). */
export function rampBytes(stops: readonly ThemeStop[], size = 256): Uint8Array {
  if (stops.length === 0) throw new Error('A ramp needs at least one colour stop.');
  const sorted = [...stops].sort((a, b) => a.at - b.at).map((s) => ({ at: s.at, rgb: parseHex(s.color) }));
  const out = new Uint8Array(size * 4);
  for (let i = 0; i < size; i++) {
    const t = size === 1 ? 0 : i / (size - 1);
    let k = 0;
    while (k < sorted.length - 1 && t > sorted[k + 1].at) k++;
    const a = sorted[k];
    const b = sorted[Math.min(k + 1, sorted.length - 1)];
    const span = b.at - a.at;
    const f = span <= 0 ? 0 : Math.min(1, Math.max(0, (t - a.at) / span));
    for (let c = 0; c < 3; c++) out[i * 4 + c] = Math.round(a.rgb[c] + (b.rgb[c] - a.rgb[c]) * f);
    out[i * 4 + 3] = 255;
  }
  return out;
}
