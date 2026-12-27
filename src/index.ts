export { bake, type BakeOptions } from './bake.js';
export { fetchGeology, classifyRock } from './geology.js';
export { createGlo30 } from './sources/glo30.js';
export { createTerrainTiles } from './sources/terrain-tiles.js';
export { createHttp, type Http } from './http.js';
export { fetchWays, joinWays, routeFromWays, type OsmRoute, type OsmWay, type RouteDirection } from './osm.js';
export { chooseSource, type Sources } from './choose.js';
export { boundsFromCenter, parseBounds, parseLength } from './units.js';
export {
  NoCoverageError,
  type BakedGeology,
  type BakedTerrain,
  type GeologyClass,
  type Bounds,
  type ElevationSource,
  type LatLon,
  type SampleContext,
  type BuiltInSourceId,
  type SourceId,
} from './types.js';
