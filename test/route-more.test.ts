import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { placeOf } from '../src/marks/index.js';
import { addRoute, addRoutes } from '../src/route/index.js';
import { clipToBlock } from '../src/route/path.js';
import type { BakedTerrain } from '../src/types.js';
import { createTerrain } from '../src/viewer/terrain.js';

const data = (name: string) => JSON.parse(readFileSync(new URL(`../demo/data/${name}`, import.meta.url), 'utf8'));
const naganuma = data('naganuma.json') as BakedTerrain;
const road = (ref: string) => data(`naganuma-road-${ref}.geojson`);
const roads = { type: 'FeatureCollection' as const, features: [road('1'), road('36'), road('198')] };

describe('clipToBlock', () => {
  it('cuts a line at the sides and keeps the parts inside', () => {
    const pieces = clipToBlock([{ x: -2, z: 0, heightM: 0 }, { x: 0, z: 0, heightM: 10 }, { x: 0, z: 3, heightM: 10 }, { x: 0.5, z: 3, heightM: 10 }, { x: 0.5, z: 0, heightM: 10 }], 1, 1);
    expect(pieces).toEqual([
      [{ x: -1, z: 0, heightM: 5 }, { x: 0, z: 0, heightM: 10 }, { x: 0, z: 1, heightM: 10 }],
      [{ x: 0.5, z: 1, heightM: 10 }, { x: 0.5, z: 0, heightM: 10 }],
    ]);
  });
  it('leaves a line inside as it is, and drops one outside', () => {
    const line = [{ x: 0, z: 0 }, { x: 0.5, z: 0.5 }];
    expect(clipToBlock(line, 1, 1)).toEqual([line]);
    expect(clipToBlock([{ x: 5, z: 0 }, { x: 5, z: 3 }], 1, 1)).toEqual([]);
  });
});

describe('addRoutes', () => {
  const glows = (route: { object: THREE.Group }) => route.object.children.some((o) => ((o as THREE.Mesh).material as THREE.ShaderMaterial).uniforms?.uMode?.value === 2);

  it('draws a file in one call, touching the terrain once, and only the named road glows', () => {
    const terrain = createTerrain(naganuma, { quality: 'low' });
    const update = vi.spyOn(terrain, 'update');
    const all = addRoutes(terrain, roads, { style: 'flat', rules: [{ where: { name: '古川佐沼線' }, glow: 'rise', glowStrength: 1.8 }] });
    expect(update).toHaveBeenCalledTimes(1);
    expect(new Set(all.routes.map((r) => r.properties.ref))).toEqual(new Set(['1', '36', '198']));
    for (const { properties, route } of all.routes) {
      expect(glows(route)).toBe(properties.ref === '1');
      if (properties.ref === '1') {
        const light = route.object.children.map((o) => ((o as THREE.Mesh).material as THREE.ShaderMaterial).uniforms).find((u) => u.uMode!.value === 2)!;
        expect(light.uStrength!.value).toBe(1.8);
      }
    }
  });

  it('changes and removes them together', () => {
    const terrain = createTerrain(naganuma, { quality: 'low' });
    const empty = terrain.object.children.length;
    const all = addRoutes(terrain, roads, { style: 'flat' });
    expect(all.routes.some((r) => glows(r.route))).toBe(false);
    all.update({ rules: [{ where: { ref: ['36', '198'] }, glow: 'curtain' }, { where: (p) => p.ref === '1', hidden: true }] });
    expect(new Set(all.routes.map((r) => r.properties.ref))).toEqual(new Set(['36', '198']));
    expect(all.routes.every((r) => glows(r.route))).toBe(true);
    all.dispose();
    expect(all.routes).toHaveLength(0);
    expect(terrain.object.children).toHaveLength(empty);
  });

  it('refuses a file without lines', () => {
    const terrain = createTerrain(naganuma, { quality: 'low' });
    expect(() => addRoutes(terrain, { type: 'FeatureCollection', features: [] })).toThrow(/LineString/);
  });
});

describe('a road that hills may hide', () => {
  it('never dips under the ground it lies on', () => {
    const terrain = createTerrain(naganuma, { quality: 'low', upsample: 3, exaggeration: 14 });
    const ground = terrain.object.children[0]!.children.find((o) => ((o as THREE.Mesh).material as THREE.ShaderMaterial).uniforms?.uStep) as THREE.Mesh;
    // three.js has no fast ray test here, so look the height up in the drawn triangles by hand
    const position = ground.geometry.getAttribute('position');
    const cols = (naganuma.cols - 1) * 3 + 1;
    const rows = (naganuma.rows - 1) * 3 + 1;
    const { width, depth } = terrain.size;
    const height = (x: number, z: number): number => {
      const c = Math.min(cols - 1.001, Math.max(0, ((x + width / 2) / width) * (cols - 1)));
      const r = Math.min(rows - 1.001, Math.max(0, ((z + depth / 2) / depth) * (rows - 1)));
      const [i, j] = [Math.floor(c), Math.floor(r)];
      const at = (ci: number, ri: number) => position.getY(ri * cols + ci);
      const [u, v] = [c - i, r - j];
      // whichever way a cell is split, the drawn ground is not above the higher of the two
      const one = u + v <= 1 ? at(i, j) + u * (at(i + 1, j) - at(i, j)) + v * (at(i, j + 1) - at(i, j)) : at(i + 1, j + 1) + (1 - u) * (at(i, j + 1) - at(i + 1, j + 1)) + (1 - v) * (at(i + 1, j) - at(i + 1, j + 1));
      const two = u >= v ? at(i, j) + u * (at(i + 1, j) - at(i, j)) + v * (at(i + 1, j + 1) - at(i + 1, j)) : at(i, j) + v * (at(i, j + 1) - at(i, j)) + u * (at(i + 1, j + 1) - at(i, j + 1));
      return Math.max(one, two);
    };
    let lowest = Infinity;
    for (const { route } of addRoutes(terrain, roads, { style: 'flat', onTop: false }).routes) {
      const band = (route.object.children[0] as THREE.Mesh).geometry.getAttribute('position');
      // across the band and along it, between the corners too
      for (let k = 0; k + 3 < band.count; k += 2) {
        for (const s of [0, 0.25, 0.5, 0.75, 1]) {
          for (const t of [0, 0.5]) {
            const mix = (get: (i: number) => number) => (get(k) * (1 - s) + get(k + 1) * s) * (1 - t) + (get(k + 2) * (1 - s) + get(k + 3) * s) * t;
            const [x, y, z] = [mix((i) => band.getX(i)), mix((i) => band.getY(i)), mix((i) => band.getZ(i))];
            lowest = Math.min(lowest, y - height(x, z));
          }
        }
      }
    }
    expect(lowest).toBeGreaterThan(0);
  });
});

describe('a route', () => {
  const grid = { cols: 3, rows: 2, heightsM: [0, 5, 1, 0, 5, 1], x0: -1, z0: -1, cellX: 1, cellZ: 2, yPerM: 0.1 };
  const line = [{ x: -1, z: 0 }, { x: 0, z: 0 }, { x: 1, z: 0 }];

  it('knows its places, and marks can stand on them', () => {
    const terrain = createTerrain(grid, { quality: 'low' });
    const route = addRoute(terrain, line);
    expect(route.pointAt(0).x).toBeCloseTo(-1);
    expect(route.pointAt(1).x).toBeCloseTo(1);
    expect(route.pointAt(0.5).x).toBeCloseTo(0, 1);
    expect(placeOf(terrain, { route, at: 'highest' }).x).toBeCloseTo(0, 1);
    expect(placeOf(terrain, { route, at: 'lowest' }).x).toBeCloseTo(-1, 1);
    expect(placeOf(terrain, { x: 0, z: 0, heightM: 20 }).y).toBeCloseTo(2);
  });
  it('gives a ribbon for your own material', () => {
    const route = addRoute(createTerrain(grid, { quality: 'low' }), line);
    const ribbon = route.ribbon(0.4);
    const uv = ribbon.getAttribute('uv');
    expect([uv.getX(0), uv.getX(uv.count - 1)]).toEqual([0, 1]);
    // faces up, so a one-sided material shows
    expect(ribbon.getAttribute('normal').getY(4)).toBeGreaterThan(0);
  });
  it('refuses an unknown effect, and takes ends and a pixel width', () => {
    const terrain = createTerrain(grid, { quality: 'low' });
    expect(() => addRoute(terrain, line, { effect: 'spin' as never })).toThrow(/effect must be one of/);
    const bars = addRoute(terrain, line, { ends: true }).object.children.length - addRoute(terrain, line).object.children.length;
    expect(bars).toBe(2);
    expect(addRoute(terrain, line, { style: 'line', widthPx: 2 }).object.children).toHaveLength(1);
  });
});
