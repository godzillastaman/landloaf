/**
 * Where the light comes from. No three.js and no DOM, so it is easy to test.
 */

export interface SunOptions {
  /** Compass direction the light comes from, in degrees clockwise from north. Default 315. */
  azimuth?: number;
  /** Height of the light above the horizon, in degrees. Default 45. */
  altitude?: number;
}

/** The defaults of GDAL's hillshade: north-west, 45° up. */
export const SUN = { azimuth: 315, altitude: 45 } as const;

/** A unit vector towards the light. x runs east, y up, z south. */
export function sunDirection(sun: SunOptions = {}): [number, number, number] {
  const azimuth = ((sun.azimuth ?? SUN.azimuth) * Math.PI) / 180;
  const altitude = ((sun.altitude ?? SUN.altitude) * Math.PI) / 180;
  return [Math.sin(azimuth) * Math.cos(altitude), Math.sin(altitude), -Math.cos(azimuth) * Math.cos(altitude)];
}

// Brightness of a side that faces 45°, 135°, 225° and 315° clockwise from the light.
const SIDE_LEVELS = [1, 0.62, 0.78, 0.9] as const;

/** Brightness of one side of the block: 0 north, 1 east, 2 south, 3 west. */
export function sideLevel(side: number, azimuth: number = SUN.azimuth): number {
  const turn = (((side * 90 - azimuth - 45) % 360) + 360) % 360;
  const at = Math.floor(turn / 90);
  const part = turn / 90 - at;
  return SIDE_LEVELS[at % 4]! * (1 - part) + SIDE_LEVELS[(at + 1) % 4]! * part;
}
