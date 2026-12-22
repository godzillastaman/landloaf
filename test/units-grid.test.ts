import { describe, expect, it } from 'vitest';
import { makeGrid } from '../src/grid.js';
import { boundsFromCenter, parseBounds, parseCenter, parseLength } from '../src/units.js';

describe('parseLength', () => {
  it('reads metres and kilometres', () => {
    expect(parseLength('500m')).toBe(500);
    expect(parseLength('7km')).toBe(7000);
    expect(parseLength('7.5 km')).toBe(7500);
    expect(parseLength(' 0.5KM ')).toBe(500);
  });
  it('refuses a bare number, other units and zero', () => {
    expect(() => parseLength('0.5')).toThrow(/unit/);
    expect(() => parseLength('5mi')).toThrow();
    expect(() => parseLength('0m')).toThrow(/greater than zero/);
    expect(() => parseLength('-3km')).toThrow();
  });
});

describe('bounds', () => {
  it('parses south,west,north,east', () => {
    expect(parseBounds('38.2, 140.7, 38.4, 141.0')).toEqual([38.2, 140.7, 38.4, 141.0]);
  });
  it('rejects wrong order, wrong count and out-of-range values', () => {
    expect(() => parseBounds('38.4,140.7,38.2,141.0')).toThrow(/south < north/);
    expect(() => parseBounds('1,2,3')).toThrow(/four numbers/);
    expect(() => parseBounds('80,0,85,10')).toThrow(/-84 and 84/);
    expect(() => parseBounds('0,170,10,181')).toThrow(/-180 and 180/);
    expect(() => parseBounds('a,b,c,d')).toThrow();
  });
  it('makes a square around a centre', () => {
    const [s, w, n, e] = boundsFromCenter(38.7, 141.1, 7000);
    const northSouthM = (n - s) * 111320;
    const eastWestM = (e - w) * 111320 * Math.cos((38.7 * Math.PI) / 180);
    expect(northSouthM).toBeCloseTo(7000, 0);
    expect(eastWestM).toBeCloseTo(7000, 0);
    expect((s + n) / 2).toBeCloseTo(38.7, 9);
    expect((w + e) / 2).toBeCloseTo(141.1, 9);
  });
  it('parses a centre', () => {
    expect(parseCenter('38.7, 141.1')).toEqual([38.7, 141.1]);
    expect(() => parseCenter('38.7')).toThrow();
  });
});

describe('makeGrid', () => {
  it('gives about `cells` cells on the long side and nine samples per point', () => {
    const g = makeGrid([38.2, 140.7, 38.4, 141.0], 100);
    expect(Math.max(g.cols, g.rows)).toBe(101);
    expect(g.points).toHaveLength(g.cols * g.rows * 9);
    expect(g.widthM).toBeGreaterThan(g.depthM * 0.9);
  });
  it('starts at the north-west corner', () => {
    const g = makeGrid([10, 20, 11, 21], 16);
    const [lat, lon] = g.points[0]!;
    expect(lat).toBeGreaterThan(10.99);
    expect(lon).toBeLessThan(20.01);
  });
  it('keeps a square area square', () => {
    const [s, w, n, e] = boundsFromCenter(0, 0, 10000);
    const g = makeGrid([s, w, n, e], 64);
    expect(g.cols).toBe(g.rows);
  });
});
