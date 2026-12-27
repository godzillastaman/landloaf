import type { Mesh, Object3D, ShaderMaterial } from 'three';
import { describe, expect, it } from 'vitest';
import { createTerrain } from '../src/viewer/terrain.js';

// quality 'low' with no line needs no canvas, so this runs without a DOM
const grid = { cols: 2, rows: 2, heightsM: [0, 1, 2, 3], x0: -1, z0: -1, cellX: 2, cellZ: 2, yPerM: 1 };

/** The switch for the even tint, in every material that has one: the ground and the water sheet. */
function plain(object: Object3D): number[] {
  const found: number[] = [];
  object.traverse((o) => {
    const value = ((o as Mesh).material as ShaderMaterial | undefined)?.uniforms?.uPlain?.value;
    if (value !== undefined) found.push(value as number);
  });
  return found;
}

describe('waterStyle', () => {
  it('is glossy unless plain is asked for, and can change later', () => {
    const terrain = createTerrain(grid, { quality: 'low', water: 1, waterExtent: 'below' });
    expect(plain(terrain.object)).toEqual([0, 0]);
    terrain.update({ waterStyle: 'plain' });
    expect(plain(terrain.object)).toEqual([1, 1]);
    terrain.update({ waterStyle: 'resin' });
    expect(plain(terrain.object)).toEqual([0, 0]);
  });
});
