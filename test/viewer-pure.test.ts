import { describe, expect, it } from 'vitest';
import type { BakedTerrain } from '../src/types.js';
import { CONTOUR_STEPS_M, chooseContourStepM } from '../src/viewer/contour.js';
import { buildSurface, gridFromBaked, heightAtScene, sampleHeightM } from '../src/viewer/surface.js';
import { THEMES, getTheme } from '../src/viewer/themes.js';
import { detectWaterLevelM, lakeMask, seaMask } from '../src/viewer/water.js';

function terrain(over: Partial<BakedTerrain> & { heights: number[]; cols: number; rows: number }): BakedTerrain {
  return {
    version: 1,
    name: 't',
    source: { id: 'glo30', label: 'x', reason: 'x', attribution: 'x' },
    bounds: [0, 0, 1, 1],
    widthM: 1000,
    depthM: 500,
    minM: 0,
    maxM: 10,
    unitM: 1,
    hints: { exaggeration: 1, contourStepM: 1 },
    ...over,
  };
}

describe('themes', () => {
  it('rejects an unknown theme name with the valid names', () => {
    expect(() => getTheme('nope' as never)).toThrow(/frost, paper, signal/);
  });

  it('every built-in ramp fits the shader', () => {
    for (const theme of Object.values(THEMES)) {
      expect(theme.above.length).toBeLessThanOrEqual(8);
      expect(theme.below.length).toBeLessThanOrEqual(8);
    }
  });

  it('picks the light ratios for a light page', () => {
    expect(THEMES.paper.lines.opacity).toBe(0.65);
    expect(THEMES.frost.lines.opacity).toBe(0.5);
    expect(THEMES.frost.tint).toBe(0);
    expect(THEMES.signal.tint).toBe(0.2);
  });
});

describe('contour step', () => {
  it('keeps the line count at or under the limit', () => {
    for (const range of [3, 54, 500, 3700, 10700]) {
      const step = chooseContourStepM(range);
      expect(range / step).toBeLessThanOrEqual(24);
      expect(CONTOUR_STEPS_M).toContain(step);
    }
  });

  it('picks the smallest step that fits', () => {
    expect(chooseContourStepM(54)).toBe(2.5);
    expect(chooseContourStepM(24)).toBe(1);
  });
});

/** A 10×10 grid whose heights all differ (at most two cells share a value). */
const spread = (top: number): number[] => Array.from({ length: 100 }, (_, i) => Math.round((i * top) / 99));

describe('water level', () => {
  it('finds a lake as the one flat height that covers a big share', () => {
    // Lowest point 1 m. Half of the grid is flat at 5 steps above it, so the lake is at 6 m.
    const heights = [...Array(50).fill(5), ...Array.from({ length: 49 }, (_, i) => 6 + i), 0];
    const t = terrain({ cols: 10, rows: 10, minM: 1, maxM: 55, unitM: 1, heights });
    expect(detectWaterLevelM(t)).toBe(6);
  });

  it('falls back to 0 m when the area crosses sea level', () => {
    const t = terrain({ cols: 10, rows: 10, minM: -50, maxM: 20, unitM: 1, heights: spread(70) });
    expect(detectWaterLevelM(t)).toBe(0);
  });

  it('returns null for dry land', () => {
    const t = terrain({ cols: 10, rows: 10, minM: 100, maxM: 400, unitM: 1, heights: spread(300) });
    expect(detectWaterLevelM(t)).toBeNull();
  });

  it('ignores a flat area high in the range', () => {
    // 20 cells flat at 300 steps above the lowest point: high in the range, so not water.
    const heights = [...Array(20).fill(300), ...spread(79).slice(0, 80)];
    const t = terrain({ cols: 10, rows: 10, minM: 100, maxM: 400, unitM: 1, heights });
    expect(detectWaterLevelM(t)).toBeNull();
  });
});

describe('lake area', () => {
  // 7×5: a lake on the left, a ridge, then low fields at the same height on the right
  const row = [6, 6, 6, 20, 6, 4, 4];
  const heights = [...row, ...row, ...row, ...row, ...row];
  heights[2 * 7 + 1] = 7; // a speck in the middle of the lake

  it('wets only the largest connected flat area, specks included', () => {
    const mask = lakeMask(7, heights, 6);
    expect([...mask.slice(14, 21)]).toEqual([1, 1, 1, 0, 0, 0, 0]);
  });

  it('takes every sea area at the edge', () => {
    // two coasts at 0 m, split by a ridge
    const coast = [0, 0, 5, 9, 5, 0, 0];
    const mask = seaMask(7, [...coast, ...coast, ...coast], 0);
    expect([...mask.slice(0, 7)]).toEqual([1, 1, 0, 0, 0, 1, 1]);
  });

  it('flattens the lake to one level', () => {
    const grid = { cols: 7, rows: 5, heightsM: heights, x0: 0, z0: 0, cellX: 1, cellZ: 1, yPerM: 1 };
    const a = buildSurface(grid, { zeroM: 4, upsample: 3, slopeExaggeration: 1, lake: { mask: lakeMask(7, heights, 6), levelM: 6 } });
    for (let i = 0; i < a.wet.length; i++) {
      if (a.wet[i]! >= 0.5) expect(a.heights[i]).toBe(2);
      // the shore never dips under the water
      else if (a.wet[i]! > 0) expect(a.heights[i]).toBeGreaterThanOrEqual(2);
    }
    expect(a.wet.some((w) => w === 1)).toBe(true);
  });
});

describe('surface', () => {
  const t = terrain({ cols: 3, rows: 2, widthM: 2000, depthM: 1000, minM: 10, maxM: 30, unitM: 1, heights: [0, 5, 20, 3, 0, 10] });

  it('places the area centred on the origin', () => {
    const g = gridFromBaked(t, { exaggeration: 1 });
    expect([g.x0, g.z0, g.cellX, g.cellZ]).toEqual([-50, -25, 50, 50]);
    expect(Array.from(g.heightsM)).toEqual([10, 15, 30, 13, 10, 20]);
    expect(g.yPerM).toBeCloseTo(100 / 2000, 8);
  });

  it('follows your own projection', () => {
    const g = gridFromBaked(t, { toScene: (lat, lon) => ({ x: lon * 10, z: -lat * 4 }), yPerM: 0.2 });
    expect([g.x0, g.z0, g.cellX, g.cellZ, g.yPerM]).toEqual([0, -4, 5, 4, 0.2]);
  });

  it('keeps stored values on grid points when smoothing', () => {
    const g = gridFromBaked(t);
    expect(sampleHeightM(g, 2, 0)).toBe(30);
    expect(heightAtScene(g, -50, 25)).toBe(13);
  });

  it('puts zeroM at y = 0 and faces upwards', () => {
    const a = buildSurface(gridFromBaked(t), { zeroM: 10, upsample: 1, slopeExaggeration: 2.5 });
    expect(a.minM).toBe(0);
    expect(a.positions[1]).toBe(0);
    for (let k = 0; k < a.indices.length; k += 3) {
      const p = (n: number) => [a.positions[n * 3], a.positions[n * 3 + 1], a.positions[n * 3 + 2]];
      const [p0, p1, p2] = [p(a.indices[k]), p(a.indices[k + 1]), p(a.indices[k + 2])];
      const u = [p1[0] - p0[0], p1[1] - p0[1], p1[2] - p0[2]];
      const v = [p2[0] - p0[0], p2[1] - p0[1], p2[2] - p0[2]];
      expect(u[2] * v[0] - u[0] * v[2]).toBeGreaterThan(0);
    }
  });

  it('refuses a grid that does not match its size', () => {
    expect(() => gridFromBaked(terrain({ cols: 3, rows: 3, heights: [0, 1] }))).toThrow(/3×3 grid/);
  });
});
