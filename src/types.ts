/** [lat, lon] in degrees. */
export type LatLon = readonly [lat: number, lon: number];

/** [south, west, north, east] in degrees. */
export type Bounds = readonly [south: number, west: number, north: number, east: number];

export type BuiltInSourceId = 'glo30' | 'terrain-tiles';

/** A built-in source, or the id of your own. */
export type SourceId = BuiltInSourceId | (string & {});

export interface SampleContext {
  /** Approximate distance between sample points, in metres. */
  spacingM: number;
  /** Latitude of the middle of the area. */
  midLat: number;
}

/**
 * A place to read elevation from. A source answers one question:
 * "what is the height at these points?". Add your own by implementing this.
 */
export interface ElevationSource {
  id: SourceId;
  label: string;
  attribution: string;
  /** Heights in metres, in the same order as `points`. Throws NoCoverageError if the source has no data there. */
  sample(points: readonly LatLon[], ctx: SampleContext): Promise<Float32Array>;
}

/** The source has no data for the requested area. */
export class NoCoverageError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'NoCoverageError';
  }
}

export type GeologyClass =
  | 'limestone'
  | 'sedimentary'
  | 'sediment'
  | 'volcanic'
  | 'plutonic'
  | 'metamorphic'
  | 'mixed'
  | 'unknown';

/** Rock at the surface along the edge of the area. */
export interface BakedGeology {
  /** Show this wherever you credit your data. */
  attribution: string;
  /** Equal parts of the four sides, clockwise from the north-west corner. */
  edge: GeologyClass[];
}

export interface BakedTerrain {
  /** File format version. */
  version: 1;
  name: string;
  source: {
    id: SourceId;
    label: string;
    /** Why this source was picked. */
    reason: string;
    attribution: string;
  };
  bounds: Bounds;
  /** East-west and north-south size of the area, in metres. */
  widthM: number;
  depthM: number;
  cols: number;
  rows: number;
  /** Lowest and highest height in the area, in metres. */
  minM: number;
  maxM: number;
  /** One step of `heights`, in metres. Real height = minM + heights[i] * unitM. */
  unitM: number;
  /** Row by row from the north-west corner. */
  heights: number[];
  /** Only when baked with `--geology`. */
  geology?: BakedGeology;
  /** Starting values for a viewer. Not part of the data. */
  hints: {
    exaggeration: number;
    contourStepM: number;
    /** Height in metres where the block should end, if you chose one. */
    baseM?: number;
    /** Water level in metres, or `false` for none, if you chose. */
    water?: number | false;
  };
}
