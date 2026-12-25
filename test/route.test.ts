import { addRoute } from '../src/route/index.js';
import { createTerrain } from '../src/viewer/terrain.js';
import { describe, expect, it, vi } from 'vitest';
import { mixVivid } from '../src/route/color.js';
import { type Vec3, asLoop, coordinatesOf, fractions, leftOf, smooth } from '../src/route/path.js';
import { THEMES } from '../src/viewer/themes.js';
import { waterWalls } from '../src/viewer/walls.js';

const square: Vec3[] = [[0, 0, 0], [1, 0, 0], [1, 0, 1], [0, 0, 1]];

describe('route path', () => {
  it('reads the first LineString', () => {
    const coordinates = [[1, 2], [3, 4]];
    expect(coordinatesOf({ type: 'Feature', geometry: { type: 'LineString', coordinates } })).toBe(coordinates);
    expect(() => coordinatesOf({ type: 'FeatureCollection', features: [] })).toThrow('LineString');
  });
  it('sees a loop when the last point repeats the first', () => {
    const loop = asLoop([...square, square[0]]);
    expect(loop.closed).toBe(true);
    expect(loop.points).toHaveLength(4);
    expect(asLoop(square).closed).toBe(false);
  });
  it('smooths through the given points', () => {
    const out = smooth(square, true, 4);
    expect(out).toHaveLength(16);
    expect(out[4].map((v) => Math.round(v * 1e6) / 1e6)).toEqual(square[1]);
    expect(smooth(square, false, 4)).toHaveLength(13);
  });
  it('measures the way along and the left side', () => {
    expect(fractions(square, true)).toEqual([0, 0.25, 0.5, 0.75]);
    // heading east, left is north (negative z)
    expect(leftOf([[0, 0, 0], [1, 0, 0]], false)[0]).toEqual([0, -1]);
  });
  it('mixes blue and amber through green, not grey', () => {
    const blue = { r: 0.04, g: 0.33, b: 1 };
    const amber = { r: 1, g: 0.46, b: 0 };
    const mid = mixVivid(blue, amber, 0.5);
    expect(mid.g).toBeGreaterThan(Math.max(mid.r, mid.b));
  });
});

describe('themes', () => {
  it('has a blue, green, red theme and one with an amber middle for routes', () => {
    expect(THEMES.elevation.above.map((s) => s.color)).toEqual(['#2563eb', '#22c55e', '#ef4444']);
    expect(THEMES.rcc.route?.map((s) => s.color)).toContain('#ffb400');
  });
});

describe('water walls', () => {
  // three edge points: deep, half as deep, above the water
  const surface = new Float32Array([0, -2, 0, 1, -1, 0, 2, 1, 0]);
  it('closes only the stretches under water', () => {
    const walls = waterWalls(surface, [0, 1, 2], 0);
    expect(walls.depths).toEqual([1, 0.5, 0]);
    expect(walls.indices).toHaveLength(12);
    expect(walls.positions[13]).toBe(0);
  });
  it('has no sides on flat water', () => {
    expect(waterWalls(new Float32Array([0, 0, 0, 1, 0, 0]), [0, 1], 0.08).indices).toEqual([]);
  });
});

describe('several routes', () => {
  // quality 'low' draws no shadow texture, so this runs without a DOM
  const grid = { cols: 2, rows: 2, heightsM: [0, 1, 2, 3], x0: -1, z0: -1, cellX: 2, cellZ: 2, yPerM: 1 };
  const road = (z: number) => [{ x: -1, z }, { x: 1, z }];

  it('keeps the shadow of each route until it is removed', () => {
    const terrain = createTerrain(grid, { quality: 'low' });
    const update = vi.spyOn(terrain, 'update');
    const first = addRoute(terrain, road(-0.5));
    const second = addRoute(terrain, road(0.5));
    expect(update.mock.lastCall![0].lines).toHaveLength(2);
    first.dispose();
    expect(update.mock.lastCall![0]).toMatchObject({ overlayOnTop: true });
    expect(update.mock.lastCall![0].lines).toHaveLength(1);
    second.dispose();
    expect(update.mock.lastCall![0]).toEqual({ lines: [], overlayOnTop: false });
  });

  it('keeps the curtain inside the block', () => {
    const terrain = createTerrain(grid, { quality: 'low' });
    const route = addRoute(terrain, road(0), { glow: 'curtain' });
    route.setGlowStrength(1.8);
    for (const mesh of route.object.children) {
      const points = (mesh as import('three').Mesh).geometry.getAttribute('position');
      for (let i = 0; i < points.count; i++) expect(points.getY(i)).toBeGreaterThanOrEqual(terrain.size.floorY);
    }
  });

  it('draws every style', () => {
    const terrain = createTerrain(grid, { quality: 'low' });
    for (const style of ['raised', 'flat', 'casing', 'dashed', 'line', 'tube'] as const) {
      const plain = addRoute(terrain, road(0), { style, glow: 'none' });
      const faces = plain.object.children.length;
      expect(faces).toBeGreaterThan(0);
      plain.dispose();
      // every glow adds light to every style
      for (const glow of ['curtain', 'rise'] as const) {
        const lit = addRoute(terrain, road(0), { style, glow });
        expect(lit.object.children.length).toBeGreaterThan(faces);
        lit.dispose();
      }
    }
  });
});
