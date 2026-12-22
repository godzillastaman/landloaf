import { describe, expect, it } from 'vitest';
import type { BakedTerrain } from '../src/types.js';
import { CONTOUR_STEPS_M, chooseContourStepM } from '../src/viewer/contour.js';
import { buildTerrainArrays } from '../src/viewer/geometry.js';
import { THEMES, getTheme, parseHex, rampBytes } from '../src/viewer/themes.js';
import { detectWaterLevelM } from '../src/viewer/water.js';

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
  it('parses hex colours', () => {
    expect(parseHex('#ff8000')).toEqual([255, 128, 0]);
    expect(parseHex('#fa0')).toEqual([255, 170, 0]);
    expect(() => parseHex('red')).toThrow(/#rgb/);
  });

  it('blends a ramp from the first to the last stop', () => {
    const px = rampBytes(
      [
        { at: 0, color: '#000000' },
        { at: 1, color: '#ffffff' },
      ],
      3,
    );
    expect([...px]).toEqual([0, 0, 0, 255, 128, 128, 128, 255, 255, 255, 255, 255]);
  });

  it('holds the end colours outside the stops', () => {
    const px = rampBytes(
      [
        { at: 0.5, color: '#ff0000' },
        { at: 0.6, color: '#00ff00' },
      ],
      5,
    );
    expect([...px.slice(0, 4)]).toEqual([255, 0, 0, 255]);
    expect([...px.slice(16, 20)]).toEqual([0, 255, 0, 255]);
  });

  it('every built-in theme has a valid ramp', () => {
    for (const theme of Object.values(THEMES)) {
      expect(rampBytes(theme.above)).toHaveLength(1024);
      expect(rampBytes(theme.below)).toHaveLength(1024);
      parseHex(theme.water);
    }
  });

  it('rejects an unknown theme name with the valid names', () => {
    expect(() => getTheme('nope' as never)).toThrow(/shore, canyon, sunset, rcc, mono/);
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

describe('terrain arrays', () => {
  const t = terrain({ cols: 3, rows: 2, widthM: 2000, depthM: 1000, minM: 10, maxM: 30, unitM: 1, heights: [0, 5, 20, 3, 0, 10] });

  it('places the area and puts the lowest point at y = 0', () => {
    const a = buildTerrainArrays(t, { exaggeration: 2 });
    expect(a.width).toBe(100);
    expect(a.depth).toBe(50);
    // north-west corner
    expect([a.positions[0], a.positions[2]]).toEqual([-50, -25]);
    // south-east corner is the last point
    const last = (t.cols * t.rows - 1) * 3;
    expect([a.positions[last], a.positions[last + 2]]).toEqual([50, 25]);
    expect(Math.min(...a.heightsM) - t.minM).toBe(0);
    expect(a.positions[1]).toBe(0);
  });

  it('scales height by the exaggeration', () => {
    const one = buildTerrainArrays(t, { exaggeration: 1 });
    const two = buildTerrainArrays(t, { exaggeration: 2 });
    // index 2 is 20 m above the lowest point
    expect(two.positions[2 * 3 + 1]).toBeCloseTo(one.positions[2 * 3 + 1] * 2, 5);
    expect(one.yPerM).toBeCloseTo(100 / 2000, 8);
  });

  it('reads real height as minM + value × unitM', () => {
    const a = buildTerrainArrays(t, { exaggeration: 1 });
    expect([...a.heightsM]).toEqual([10, 15, 30, 13, 10, 20]);
  });

  it('builds upward-facing triangles', () => {
    const a = buildTerrainArrays(terrain({ cols: 2, rows: 2, heights: [0, 0, 0, 0] }), { exaggeration: 1 });
    expect(a.indices).toHaveLength(6);
    for (let k = 0; k < 6; k += 3) {
      const p = (n: number) => [a.positions[n * 3], a.positions[n * 3 + 1], a.positions[n * 3 + 2]];
      const [p0, p1, p2] = [p(a.indices[k]), p(a.indices[k + 1]), p(a.indices[k + 2])];
      const u = [p1[0] - p0[0], p1[1] - p0[1], p1[2] - p0[2]];
      const v = [p2[0] - p0[0], p2[1] - p0[1], p2[2] - p0[2]];
      const normalY = u[2] * v[0] - u[0] * v[2];
      expect(normalY).toBeGreaterThan(0);
    }
  });

  it('refuses a grid that does not match its size', () => {
    expect(() => buildTerrainArrays(terrain({ cols: 3, rows: 3, heights: [0, 1] }), { exaggeration: 1 })).toThrow(/3×3 grid/);
  });
});
