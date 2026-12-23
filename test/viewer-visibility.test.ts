import { describe, expect, it } from 'vitest';
import { createTerrain } from '../src/viewer/terrain.js';

// quality 'low' with no line needs no canvas, so this runs without a DOM
const grid = { cols: 2, rows: 2, heightsM: [0, 1, 2, 3], x0: -1, z0: -1, cellX: 2, cellZ: 2, yPerM: 1 };

describe('visibility', () => {
  it('leaves the visibility of the returned object to you', () => {
    const terrain = createTerrain(grid, { quality: 'low' });
    terrain.object.visible = false;
    terrain.setAppear(0.5);
    terrain.setFrameFade(0.5);
    terrain.update({ theme: 'paper' });
    expect(terrain.object.visible).toBe(false);
  });

  it('still hides the terrain at appear 0, also after a rebuild', () => {
    const terrain = createTerrain(grid, { quality: 'low' });
    const inner = () => terrain.object.children[0]!.visible;
    terrain.setAppear(0);
    expect(inner()).toBe(false);
    terrain.update({ exaggeration: 2, upsample: 2 });
    expect(inner()).toBe(false);
    terrain.setAppear(1);
    expect(inner()).toBe(true);
  });
});
