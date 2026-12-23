import { describe, expect, it } from 'vitest';
import { sideLevel, sunDirection } from '../src/viewer/light.js';

describe('sunDirection', () => {
  it('comes from the north-west, 45° up, by default', () => {
    const [x, y, z] = sunDirection();
    expect(x).toBeCloseTo(-0.5);
    expect(y).toBeCloseTo(Math.SQRT1_2);
    expect(z).toBeCloseTo(-0.5);
  });
  it('takes an azimuth clockwise from north and an altitude', () => {
    const [x, y, z] = sunDirection({ azimuth: 90, altitude: 0 });
    expect(x).toBeCloseTo(1);
    expect(y).toBeCloseTo(0);
    expect(z).toBeCloseTo(0);
  });
});

describe('sideLevel', () => {
  it('keeps the same four levels with the default light', () => {
    expect([0, 1, 2, 3].map((s) => sideLevel(s))).toEqual([1, 0.62, 0.78, 0.9]);
  });
  it('turns with the light', () => {
    expect([0, 1, 2, 3].map((s) => sideLevel(s, 45))).toEqual([0.9, 1, 0.62, 0.78]);
  });
  it('blends between two sides for directions in between', () => {
    expect(sideLevel(0, 0)).toBeCloseTo((0.9 + 1) / 2);
  });
});
