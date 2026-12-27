import { describe, expect, it } from 'vitest';
import { createHttp } from '../src/http.js';
import { type OsmWay, fetchWays, joinWays, routeFromWays } from '../src/osm.js';
import { resolveRouteArgs } from '../src/route-args.js';
import { fakeFetch } from './helpers.js';

// corners of a square, 1 south-west, 2 south-east, 3 north-east, 4 north-west
const at: Record<number, [number, number]> = { 1: [0, 0], 2: [1, 0], 3: [1, 1], 4: [0, 1], 5: [3, 3], 6: [4, 3] };
const way = (id: number, ...nodes: number[]): OsmWay => ({ id, nodes, coordinates: nodes.map((n) => at[n]!) });

describe('joinWays', () => {
  it('joins ways given in any order and drawn in any direction', () => {
    const line = joinWays([way(10, 1, 2), way(12, 4, 3), way(11, 2, 3)]);
    expect(line).toEqual({ coordinates: [at[1], at[2], at[3], at[4]], closed: false, ways: [10, 11, 12] });
  });
  it('closes a loop, starting with the first way', () => {
    const loop = joinWays([way(11, 2, 3), way(10, 2, 1), way(12, 3, 4, 1)]);
    expect(loop.closed).toBe(true);
    expect(loop.ways).toEqual([11, 12, 10]);
    expect(loop.coordinates).toEqual([at[2], at[3], at[4], at[1], at[2]]);
  });
  it('takes a loop that is one way', () => {
    expect(joinWays([way(10, 1, 2, 3, 1)])).toMatchObject({ closed: true, ways: [10] });
  });
  it('takes every way when a line crosses itself', () => {
    const line = joinWays([way(10, 4, 1), way(11, 1, 2, 3, 1), way(12, 1, 5)]);
    expect(line.ways).toEqual([10, 11, 12]);
    expect(line.coordinates).toHaveLength(6);
  });
  it('says where the ways do not meet', () => {
    expect(() => joinWays([way(10, 1, 2), way(20, 5, 6)])).toThrow(/4 ends[\s\S]*way 10 ends at 0\.000000,1\.000000 \(node 2\); the nearest other end is way 20/);
  });
  it('says which loop is apart', () => {
    expect(() => joinWays([way(10, 1, 2, 1), way(20, 5, 6, 5)])).toThrow(/20 never meet way 10/);
  });
});

describe('routeFromWays', () => {
  const ring = [way(10, 1, 2, 3, 4, 1)];
  it('turns the loop the way you ask', () => {
    expect(routeFromWays(ring, { direction: 'counterclockwise' }).geometry.coordinates[1]).toEqual(at[2]);
    expect(routeFromWays(ring, { direction: 'clockwise' }).geometry.coordinates[1]).toEqual(at[4]);
    expect(routeFromWays(ring, { direction: 'reverse' }).geometry.coordinates[1]).toEqual(at[4]);
  });
  it('refuses clockwise for an open line', () => {
    expect(() => routeFromWays([way(10, 1, 2)], { direction: 'clockwise' })).toThrow(/needs a loop/);
  });
  it('carries the notice', () => {
    expect(routeFromWays([{ ...ring[0]!, name: 'Ring' }]).properties).toMatchObject({
      name: 'Ring',
      attribution: '© OpenStreetMap contributors',
      license: 'ODbL-1.0',
    });
  });
});

describe('fetchWays', () => {
  const answer = (body: object) => createHttp(fakeFetch(() => Buffer.from(JSON.stringify(body))));
  it('reads the ways in the order asked', async () => {
    const element = (id: number) => ({ type: 'way', id, tags: { name: `w${id}` }, nodes: [1, 2], geometry: [{ lat: 5, lon: 6 }, { lat: 7, lon: 8 }] });
    const ways = await fetchWays([2, 1], answer({ elements: [element(1), element(2)] }));
    expect(ways.map((w) => w.name)).toEqual(['w2', 'w1']);
    expect(ways[0]!.coordinates).toEqual([[6, 5], [8, 7]]);
  });
  it('names the ids that are not there, and passes on a timeout', async () => {
    await expect(fetchWays([9], answer({ elements: [] }))).rejects.toThrow(/No way with this id.*9/);
    await expect(fetchWays([9], answer({ elements: [], remark: 'timed out' }))).rejects.toThrow(/timed out/);
  });
});

describe('landloaf route', () => {
  it('reads ids, direction and output', () => {
    expect(resolveRouteArgs(['--way', '1, 2', '--way', '3', '--direction', 'reverse', '--out', 'x.geojson'])).toEqual({
      ways: [1, 2, 3],
      direction: 'reverse',
      name: undefined,
      out: 'x.geojson',
    });
  });
  it('refuses no ids, bad ids and bad directions', () => {
    expect(() => resolveRouteArgs([])).toThrow(/which ways/);
    expect(() => resolveRouteArgs(['--way', 'abc'])).toThrow(/abc/);
    expect(() => resolveRouteArgs(['--way', '1', '--direction', 'left'])).toThrow(/--direction/);
  });
});
