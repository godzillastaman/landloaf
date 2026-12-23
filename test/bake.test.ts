import { describe, expect, it } from 'vitest';
import { bake } from '../src/bake.js';
import { chooseSource, type Sources } from '../src/choose.js';
import { createHttp } from '../src/http.js';
import { createGlo30, tileName } from '../src/sources/glo30.js';
import { createTerrainTiles } from '../src/sources/terrain-tiles.js';
import { NoCoverageError, type ElevationSource } from '../src/types.js';
import { cog, fakeFetch, terrariumPng } from './helpers.js';

const flatTiles = (metres: number) => (url: string) =>
  url.includes('elevation-tiles-prod') ? terrariumPng(256, () => metres) : undefined;

describe('tileName', () => {
  it('names tiles by their south-west corner', () => {
    expect(tileName(38.7, 141.1)).toBe('Copernicus_DSM_COG_10_N38_00_E141_00_DEM');
    expect(tileName(-33.9, -70.5)).toBe('Copernicus_DSM_COG_10_S34_00_W071_00_DEM');
  });
});

describe('Terrain Tiles source', () => {
  it('reads a flat tile', async () => {
    const src = createTerrainTiles(createHttp(fakeFetch(flatTiles(250))));
    const h = await src.sample([[38.7, 141.1], [38.71, 141.11]], { spacingM: 100, midLat: 38.7 });
    expect(Array.from(h)).toEqual([250, 250]);
  });
  it('fails loudly when a tile is missing', async () => {
    const src = createTerrainTiles(createHttp(fakeFetch(() => undefined)));
    await expect(src.sample([[0, 0]], { spacingM: 1000, midLat: 0 })).rejects.toThrow(/404/);
  });
});

describe('GLO-30 source', () => {
  const name = tileName(38.5, 141.5);
  const tif = cog({ size: 320, tile: 64, lat0: 39, lon0: 141, predictor: 3, metres: (c) => 100 + c });
  const files = (url: string) => (url.includes(name) ? tif : undefined);

  it('interpolates a ramp in longitude', async () => {
    const src = createGlo30(createHttp(fakeFetch(files)));
    // pixel centre of column c sits at lon = 141 + (c + 0.5) / 320, so height 100 + c
    const lon = 141 + (160.5) / 320;
    const h = await src.sample([[38.5, lon], [38.5, lon + 0.5 / 320]], { spacingM: 30, midLat: 38.5 });
    expect(h[0]).toBeCloseTo(260, 2);
    expect(h[1]).toBeCloseTo(260.5, 2);
  });
  it('reports a missing tile as NoCoverageError', async () => {
    const src = createGlo30(createHttp(fakeFetch(files)));
    await expect(src.sample([[10.5, 10.5]], { spacingM: 30, midLat: 10.5 })).rejects.toBeInstanceOf(NoCoverageError);
  });
});

function fakeSource(id: 'glo30' | 'terrain-tiles', metres: number, fail?: Error): ElevationSource & { calls: number } {
  const s = {
    id, label: id, attribution: `${id} attribution`, calls: 0,
    async sample(points: readonly unknown[]) {
      s.calls++;
      if (fail) throw fail;
      return new Float32Array(points.length).fill(metres);
    },
  };
  return s;
}

describe('chooseSource', () => {
  const area = [38.6, 141.0, 38.8, 141.2] as const;
  it('uses GLO-30 for a small land area', async () => {
    const sources: Sources = { glo30: fakeSource('glo30', 30), 'terrain-tiles': fakeSource('terrain-tiles', 30) };
    expect((await chooseSource(area, sources)).id).toBe('glo30');
  });
  it('uses Terrain Tiles when there is sea', async () => {
    const sources: Sources = { glo30: fakeSource('glo30', 30), 'terrain-tiles': fakeSource('terrain-tiles', -200) };
    const r = await chooseSource(area, sources);
    expect(r.id).toBe('terrain-tiles');
    expect(r.reason).toMatch(/sea/);
  });
  it('uses Terrain Tiles for a wide area', async () => {
    const sources: Sources = { glo30: fakeSource('glo30', 30), 'terrain-tiles': fakeSource('terrain-tiles', 30) };
    const r = await chooseSource([35, 135, 37, 138], sources);
    expect(r.id).toBe('terrain-tiles');
    expect(r.reason).toMatch(/wide/);
  });
  it('obeys a forced source without sampling', async () => {
    const tiles = fakeSource('terrain-tiles', 30);
    const sources: Sources = { glo30: fakeSource('glo30', 30), 'terrain-tiles': tiles };
    expect((await chooseSource(area, sources, 'glo30')).id).toBe('glo30');
    expect(tiles.calls).toBe(0);
  });
});

describe('bake', () => {
  const area = [38.6, 141.0, 38.8, 141.2] as const;

  it('bakes a flat area to all zeros and records where it came from', async () => {
    const sources: Sources = { glo30: fakeSource('glo30', 500), 'terrain-tiles': fakeSource('terrain-tiles', 500) };
    const t = await bake({ bounds: area, cells: 32, name: 'flat', sources });
    expect(t.heights.every((h) => h === 0)).toBe(true);
    expect(t.minM).toBe(500);
    expect(t.maxM).toBe(500);
    expect(t.heights).toHaveLength(t.cols * t.rows);
    expect(t.source.id).toBe('glo30');
    expect(t.source.attribution).toBe('glo30 attribution');
    expect(t.version).toBe(1);
  });

  it('falls back to Terrain Tiles when GLO-30 has no tile, and says so', async () => {
    const sources: Sources = {
      glo30: fakeSource('glo30', 0, new NoCoverageError('no tile')),
      'terrain-tiles': fakeSource('terrain-tiles', 12),
    };
    const t = await bake({ bounds: area, cells: 32, sources });
    expect(t.source.id).toBe('terrain-tiles');
    expect(t.source.reason).toMatch(/no data/);
  });

  it('does not fall back when the source was forced', async () => {
    const sources: Sources = {
      glo30: fakeSource('glo30', 0, new NoCoverageError('no tile')),
      'terrain-tiles': fakeSource('terrain-tiles', 12),
    };
    await expect(bake({ bounds: area, cells: 32, sources, source: 'glo30' })).rejects.toBeInstanceOf(NoCoverageError);
  });

  it('keeps tenths of a metre in flat areas and whole metres in mountains', async () => {
    const ramp = (range: number): ElevationSource => ({
      id: 'glo30', label: 'g', attribution: '',
      async sample(points) { return Float32Array.from(points, (_, i) => (i / points.length) * range); },
    });
    const flat = await bake({ bounds: area, cells: 32, source: 'glo30', sources: { glo30: ramp(20), 'terrain-tiles': fakeSource('terrain-tiles', 0) } });
    const tall = await bake({ bounds: area, cells: 32, source: 'glo30', sources: { glo30: ramp(2000), 'terrain-tiles': fakeSource('terrain-tiles', 0) } });
    expect(flat.unitM).toBe(0.1);
    expect(tall.unitM).toBe(1);
    // real height = minM + heights * unitM must stay within one unit of the truth
    const last = flat.heights[flat.heights.length - 1]!;
    expect(flat.minM + last * flat.unitM).toBeGreaterThan(19.8);
    expect(flat.minM + last * flat.unitM).toBeLessThanOrEqual(flat.maxM + 1e-9);
    expect(tall.hints.contourStepM).toBeGreaterThanOrEqual(100);
  });

  it('stores the height step you ask for', async () => {
    const sources = { glo30: fakeSource('glo30', 5.3), 'terrain-tiles': fakeSource('terrain-tiles', 0) };
    const t = await bake({ bounds: area, cells: 32, source: 'glo30', unitM: 0.5, sources });
    expect(t.unitM).toBe(0.5);
    expect(t.minM).toBe(5);
  });

  it('bakes from your own source without asking the built-in ones', async () => {
    const builtIn = fakeSource('terrain-tiles', 0);
    const own: ElevationSource = {
      id: 'my-survey',
      label: 'My survey',
      attribution: 'me',
      async sample(points) {
        return new Float32Array(points.length).fill(42);
      },
    };
    const t = await bake({ bounds: area, cells: 32, source: own, sources: { glo30: builtIn, 'terrain-tiles': builtIn } });
    expect(t.source).toEqual({ id: 'my-survey', label: 'My survey', reason: 'your own source', attribution: 'me' });
    expect(t.minM).toBe(42);
    expect(builtIn.calls).toBe(0);
  });

  it('rejects a bad number of cells', async () => {
    const sources: Sources = { glo30: fakeSource('glo30', 1), 'terrain-tiles': fakeSource('terrain-tiles', 1) };
    await expect(bake({ bounds: area, cells: 8, sources })).rejects.toThrow(/16 to 512/);
  });

  it('works end to end over fake HTTP (sea area → Terrain Tiles)', async () => {
    const http = createHttp(fakeFetch(flatTiles(-1500)));
    const t = await bake({ bounds: [20, 130, 21, 131], cells: 24, http });
    expect(t.source.id).toBe('terrain-tiles');
    expect(t.minM).toBe(-1500);
    expect(t.maxM).toBe(-1500);
    expect(http.bytes).toBeGreaterThan(0);
  });
});
