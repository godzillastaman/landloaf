export { createTerrain, type ContourOptions, type TerrainHandle, type TerrainOptions } from './terrain.js';
export type { SunOptions } from './light.js';
export { mountTerrain, type MountOptions, type Viewer } from './mount.js';
export {
  THEMES,
  GEOLOGY_COLORS,
  ROUTE_STOPS,
  getTheme,
  surfaceTheme,
  type ColorValue,
  type SurfaceColors,
  type SurfaceMode,
  type Theme,
  type ThemeId,
  type ThemeStop,
} from './themes.js';
export { chooseContourStepM, CONTOUR_STEPS_M } from './contour.js';
export { detectWater, detectWaterLevelM, lakeMask, seaMask, type DetectedWater } from './water.js';
export {
  buildSurface,
  gridFromBaked,
  heightAtScene,
  sampleHeightM,
  sceneProjection,
  type GroundPoint,
  type HeightGrid,
  type PlacementOptions,
  type SurfaceArrays,
} from './surface.js';
export type { BakedTerrain } from '../types.js';
