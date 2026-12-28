import { describe, expect, it } from 'vitest';
import { addRoute, addRoutes } from '../src/route/index.js';
import { NARROWEST_WIDTH, STANDARD_WIDTH, autoWidth } from '../src/route/width.js';
import { createTerrain } from '../src/viewer/terrain.js';

/** A road along x that swings from side to side, `size` out and back every `size * 2`. */
const zigzag = (size: number, z = 0) => Array.from({ length: Math.floor(80 / size) }, (_, i) => ({ x: -40 + i * size, z: z + (i % 2) * size * 2 }));
const straight = (z = 0) => [{ x: -40, z }, { x: 40, z }];
const circle = Array.from({ length: 60 }, (_, i) => ({ x: 40 * Math.cos((i / 60) * Math.PI * 2), z: 40 * Math.sin((i / 60) * Math.PI * 2) }));

describe('autoWidth', () => {
  it('keeps the standard width for roads that are easy to read', () => {
    expect(autoWidth([{ points: straight() }])).toBe(STANDARD_WIDTH);
    expect(autoWidth([{ points: circle, closed: true }])).toBe(STANDARD_WIDTH);
    expect(autoWidth([{ points: zigzag(20) }])).toBe(STANDARD_WIDTH);
  });
  it('gets narrower as the bends get smaller, and stops at the narrowest', () => {
    const widths = [20, 6, 4, 1, 0.3].map((size) => autoWidth([{ points: zigzag(size) }]));
    expect(widths).toEqual([...widths].sort((a, b) => b - a));
    expect(widths.some((w) => w < STANDARD_WIDTH && w > NARROWEST_WIDTH)).toBe(true);
    expect(widths.at(-1)).toBe(NARROWEST_WIDTH);
  });
  it('does not depend on how many points describe the road', () => {
    const coarse = straight();
    const fine = Array.from({ length: 801 }, (_, i) => ({ x: -40 + i / 10, z: 0 }));
    expect(autoWidth([{ points: fine }])).toBe(autoWidth([{ points: coarse }]));
  });
  it('takes a road that is too short, repeated points and nothing at all', () => {
    expect(autoWidth([])).toBe(STANDARD_WIDTH);
    expect(autoWidth([{ points: [{ x: 0, z: 0 }, { x: 0.1, z: 0 }] }])).toBe(STANDARD_WIDTH);
    expect(autoWidth([{ points: [{ x: 0, z: 0 }, { x: 0, z: 0 }, { x: 9, z: 0 }] }])).toBe(STANDARD_WIDTH);
  });
});

describe('width of a route', () => {
  const grid = { cols: 2, rows: 2, heightsM: [0, 0, 0, 0], x0: -50, z0: -50, cellX: 100, cellZ: 100, yPerM: 1 };
  const terrain = () => createTerrain(grid, { quality: 'low' });
  const positions = (object: import('three').Object3D) => object.children.map((m) => [...(m as import('three').Mesh).geometry.getAttribute('position').array]);

  it('is 1.8 unless asked, whatever the road', () => {
    expect(addRoute(terrain(), zigzag(0.5)).width).toBe(1.8);
    expect(addRoute(terrain(), zigzag(0.5), { width: 3 }).width).toBe(3);
  });
  it('draws auto the same as the number it picked', () => {
    const auto = addRoute(terrain(), zigzag(0.5), { width: 'auto' });
    expect(auto.width).toBe(NARROWEST_WIDTH);
    expect(positions(auto.object)).toEqual(positions(addRoute(terrain(), zigzag(0.5), { width: NARROWEST_WIDTH }).object));
    const ribbon = auto.ribbon().getAttribute('position');
    expect(Math.hypot(ribbon.getX(0) - ribbon.getX(1), ribbon.getZ(0) - ribbon.getZ(1))).toBeCloseTo(NARROWEST_WIDTH);
  });
  it('is shared by the auto roads of a file, and leaves the others', () => {
    // a baked file puts places on the map; this grid has none, so say where they are
    const land = terrain();
    land.project = (lat, lon) => ({ x: lon, y: 0, z: lat });
    const road = (name: string, points: { x: number; z: number }[]) => ({
      type: 'Feature' as const, properties: { name }, geometry: { type: 'LineString', coordinates: points.map((p) => [p.x, p.z]) },
    });
    const data = { type: 'FeatureCollection' as const, features: [road('winding', zigzag(0.5)), road('straight', straight(20)), road('fixed', straight(-20))] };
    const roads = addRoutes(land, data, { width: 'auto', rules: [{ where: { name: 'fixed' }, width: 1.2 }] });
    const [winding, plain, fixed] = roads.routes.map((r) => r.route.width);
    expect(winding).toBeLessThan(STANDARD_WIDTH);
    expect(plain).toBe(winding);
    expect(fixed).toBe(1.2);
  });
});
