import type { Bounds } from './types.js';

const METRES_PER_DEGREE = 111_320;

/**
 * "500m", "7km", "7.5 km" → metres. A bare number is rejected on purpose:
 * "0.5" could mean 0.5 km or 0.5 m.
 */
export function parseLength(text: string): number {
  const m = /^\s*(\d+(?:\.\d+)?)\s*(m|km)\s*$/i.exec(text);
  if (!m) throw new Error(`Cannot read "${text}" as a length. Write it with a unit, like 500m or 7km.`);
  const value = Number(m[1]) * (m[2]!.toLowerCase() === 'km' ? 1000 : 1);
  if (!(value > 0)) throw new Error('A length must be greater than zero.');
  return value;
}

export function parseBounds(text: string): Bounds {
  const parts = text.split(',').map((s) => Number(s.trim()));
  if (parts.length !== 4 || parts.some((n) => !Number.isFinite(n)))
    throw new Error('--bounds takes four numbers in this order: south,west,north,east');
  return validateBounds(parts as unknown as Bounds);
}

export function validateBounds(bounds: Bounds): Bounds {
  const [s, w, n, e] = bounds;
  if (!(s < n && w < e)) throw new Error('Bounds must be south,west,north,east with south < north and west < east.');
  if (s < -84 || n > 84) throw new Error('Latitude must be between -84 and 84.');
  if (w < -180 || e > 180) throw new Error('Longitude must be between -180 and 180.');
  return bounds;
}

/** "lat,lon" → [lat, lon]. */
export function parseCenter(text: string): [number, number] {
  const parts = text.split(',').map((s) => Number(s.trim()));
  if (parts.length !== 2 || parts.some((n) => !Number.isFinite(n)))
    throw new Error('--center takes two numbers: lat,lon');
  return [parts[0]!, parts[1]!];
}

/** A square of the given side length (metres) around a point. */
export function boundsFromCenter(lat: number, lon: number, sizeM: number): Bounds {
  const half = sizeM / 2;
  const dLat = half / METRES_PER_DEGREE;
  const dLon = half / (METRES_PER_DEGREE * Math.cos((lat * Math.PI) / 180));
  return validateBounds([lat - dLat, lon - dLon, lat + dLat, lon + dLon]);
}

export { METRES_PER_DEGREE };
