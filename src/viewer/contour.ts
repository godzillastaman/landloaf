/** Contour spacings to pick from, in metres. */
export const CONTOUR_STEPS_M: readonly number[] = [
  0.5, 1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10, 12, 15, 20, 25, 30, 40, 50, 100, 200, 250, 500, 1000,
];

/** Line look, in CSS pixels. Every `majorEvery`-th line is drawn heavier. */
export const LINE = { width: 1, majorWidth: 1.8, majorEvery: 5 } as const;

/** Most contour lines to draw over the height range. */
export const MAX_LEVELS = 24;

/** The smallest listed spacing that keeps the line count at or under `maxLevels`. */
export function chooseContourStepM(rangeM: number, maxLevels = MAX_LEVELS): number {
  for (const step of CONTOUR_STEPS_M) {
    if (rangeM / step <= maxLevels) return step;
  }
  return CONTOUR_STEPS_M[CONTOUR_STEPS_M.length - 1];
}
