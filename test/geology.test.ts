import { describe, expect, it } from 'vitest';
import { classifyRock, edgePoints, fetchGeology, pickUnit } from '../src/geology.js';
import type { Http } from '../src/http.js';

describe('classifyRock', () => {
  it('takes the rock named first', () => {
    expect(classifyRock('Major:{sandstone,limestone}, Minor:{chert}')).toBe('sedimentary');
    expect(classifyRock('Redwall Limestone')).toBe('limestone');
    expect(classifyRock('tuffaceous sandstone siltstone lignite')).toBe('sedimentary');
    expect(classifyRock('basalt lava & pyroclastic rocks')).toBe('volcanic');
    expect(classifyRock('metavolcanic, andesite, basalt')).toBe('metamorphic');
    expect(classifyRock('Granite, granitic pegmatite, and aplite')).toBe('plutonic');
  });

  it('tells loose ground from rock', () => {
    expect(classifyRock('silt clay peat')).toBe('sediment');
    expect(classifyRock('river & coastal plain deposits')).toBe('sediment');
    expect(classifyRock('volcanic rocks debris avalanche deposits')).toBe('volcanic');
  });

  it('knows a mix and admits not knowing', () => {
    expect(classifyRock('sedimentary and volcanic rocks')).toBe('mixed');
    expect(classifyRock('Kaibab Formation')).toBeNull();
  });
});

describe('geology', () => {
  it('prefers the finest map that names a rock', () => {
    const units = [
      { scale: 'tiny', lith: 'volcanic rocks', source_id: 1 },
      { scale: 'large', lith: '', name: 'Kaibab Formation', source_id: 2 },
      { scale: 'medium', lith: 'limestone', source_id: 3 },
    ];
    expect(pickUnit(units)).toEqual({ rock: 'limestone', sourceId: 3 });
    expect(pickUnit([])).toEqual({ rock: 'unknown' });
  });

  it('walks the edge clockwise from the north-west', () => {
    expect(edgePoints([0, 0, 2, 2], 1)).toEqual([[2, 1], [1, 2], [0, 1], [1, 0]]);
  });

  it('records the rocks and credits only the maps it used', async () => {
    const answer = { success: { data: [{ scale: 'small', lith: 'basalt', source_id: 7 }], refs: { 7: 'A map. ', 8: 'Unused.' } } };
    const http: Http = { bytes: 0, get: async () => ({ status: 200, body: Buffer.from(JSON.stringify(answer)) }) };
    const geology = await fetchGeology([0, 0, 1, 1], http);
    expect(geology.edge).toHaveLength(64);
    expect(new Set(geology.edge)).toEqual(new Set(['volcanic']));
    expect(geology.attribution).toContain('Original maps: A map.');
    expect(geology.attribution).not.toContain('Unused');
  });
});
