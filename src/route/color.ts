/**
 * Mixes two colours without turning grey in the middle: lightness, chroma and hue are mixed apart
 * (OKLab, the public formulas of Björn Ottosson). Values are linear RGB from 0 to 1.
 */
export interface Rgb {
  r: number;
  g: number;
  b: number;
}

function toOklch({ r, g, b }: Rgb): [number, number, number] {
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  const lightness = 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s;
  const a = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
  const bb = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
  const hue = (Math.atan2(bb, a) * 180) / Math.PI;
  return [lightness, Math.hypot(a, bb), (hue + 360) % 360];
}

function fromOklch(lightness: number, chroma: number, hue: number): Rgb {
  const rad = (hue * Math.PI) / 180;
  const a = chroma * Math.cos(rad);
  const b = chroma * Math.sin(rad);
  const l = (lightness + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (lightness - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (lightness - 0.0894841775 * a - 1.291485548 * b) ** 3;
  const clamp = (v: number): number => Math.min(1, Math.max(0, v));
  return {
    r: clamp(4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s),
    g: clamp(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s),
    b: clamp(-0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s),
  };
}

/** Hues turn the short way. Nearly opposite ones (blue and amber) go through green. */
export function mixVivid(a: Rgb, b: Rgb, t: number): Rgb {
  const [la, ca, ha] = toOklch(a);
  const [lb, cb, hb] = toOklch(b);
  let delta = ((((hb - ha + 180) % 360) + 360) % 360) - 180;
  if (delta > 150) delta -= 360;
  return fromOklch(la + (lb - la) * t, ca + (cb - ca) * t, (ha + delta * t + 360) % 360);
}
