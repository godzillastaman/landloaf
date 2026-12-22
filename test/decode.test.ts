import { describe, expect, it } from 'vitest';
import { decodeBlock, parseCogHeader } from '../src/cog.js';
import { decodeTerrarium } from '../src/png.js';
import { cog, terrariumPng } from './helpers.js';

describe('Terrarium PNG', () => {
  it('decodes heights, including below sea level', () => {
    const png = terrariumPng(8, (x, y) => (x === 0 && y === 0 ? -10000 : x === 1 && y === 0 ? 8848.5 : x * 10 + y));
    const { size, meters } = decodeTerrarium(png);
    expect(size).toBe(8);
    expect(meters[0]).toBeCloseTo(-10000, 2);
    expect(meters[1]).toBeCloseTo(8848.5, 2);
    expect(meters[3 * 8 + 5]).toBeCloseTo(53, 2);
  });
  it('rejects things that are not PNGs', () => {
    expect(() => decodeTerrarium(Buffer.from('hello world, this is not a png'))).toThrow();
  });
});

describe('COG', () => {
  for (const predictor of [1, 3] as const) {
    it(`decodes tiles with predictor ${predictor}`, () => {
      const file = cog({ size: 128, tile: 64, lat0: 39, lon0: 140, predictor, metres: (c, r) => 1000 + c + r * 0.5 });
      const info = parseCogHeader(file);
      expect(info.width).toBe(128);
      expect(info.tileWidth).toBe(64);
      expect(info.offsets).toHaveLength(4);
      expect(info.scale[0]).toBeCloseTo(1 / 128, 9);
      expect(info.tiepoint.slice(3, 5)).toEqual([140, 39]);
      // block 3 is bottom-right: columns 64.., rows 64..
      const start = info.offsets[3]!;
      const block = decodeBlock(file.subarray(start, start + info.counts[3]!), info);
      expect(block[0]).toBeCloseTo(1000 + 64 + 32, 3);
      expect(block[64 * 64 - 1]).toBeCloseTo(1000 + 127 + 63.5, 3);
    });
  }
  it('says what is wrong with an unsupported file', () => {
    expect(() => parseCogHeader(Buffer.from('MM\0*\0\0\0\b'))).toThrow(/Unexpected TIFF/);
  });
});
