import { describe, expect, it } from 'vitest';
import { resolveArgs } from '../src/args.js';

describe('resolveArgs', () => {
  it('reads --bounds', () => {
    const plan = resolveArgs(['--bounds', '38.2,140.7,38.4,141.0', '--cells', '64', '--name', 'sendai']);
    expect(plan).toMatchObject({ cells: 64, name: 'sendai', out: 'sendai.json', bounds: [38.2, 140.7, 38.4, 141.0] });
  });
  it('reads --center with --size', () => {
    const plan = resolveArgs(['--center', '38.7,141.1', '--size', '7km', '--out', 'x/y.json']);
    if (typeof plan === 'string') throw new Error('expected a plan');
    expect(plan.out).toBe('x/y.json');
    expect(plan.cells).toBe(128);
    expect(plan.bounds[2] - plan.bounds[0]).toBeCloseTo(7000 / 111320, 6);
  });
  it('asks where when nothing is given', () => {
    expect(() => resolveArgs([])).toThrow(/Tell me where/);
  });
  it('refuses a bare size', () => {
    expect(() => resolveArgs(['--center', '38.7,141.1', '--size', '7'])).toThrow(/unit/);
  });
  it('refuses --center without --size, and mixing the two ways', () => {
    expect(() => resolveArgs(['--center', '38.7,141.1'])).toThrow(/--size/);
    expect(() => resolveArgs(['--bounds', '1,2,3,4', '--center', '1,2', '--size', '1km'])).toThrow(/not both/);
  });
  it('checks cells, name and source', () => {
    const b = ['--bounds', '38.2,140.7,38.4,141.0'];
    expect(() => resolveArgs([...b, '--cells', '8'])).toThrow(/16 to 512/);
    expect(() => resolveArgs([...b, '--cells', 'abc'])).toThrow(/16 to 512/);
    expect(() => resolveArgs([...b, '--name', '../evil'])).toThrow(/--name/);
    expect(() => resolveArgs([...b, '--source', 'srtm'])).toThrow(/--source/);
    expect(resolveArgs([...b, '--source', 'glo30'])).toMatchObject({ source: 'glo30' });
  });
  it('rejects unknown options and stray words', () => {
    expect(() => resolveArgs(['--bogus'])).toThrow();
    expect(() => resolveArgs(['everest'])).toThrow();
  });
  it('answers help and version', () => {
    expect(resolveArgs(['--help'])).toBe('help');
    expect(resolveArgs(['-v'])).toBe('version');
  });
});

describe('--base', () => {
  const area = ['--bounds', '38,140,39,141'];
  it('reads sea and metres', () => {
    expect(resolveArgs([...area, '--base', 'sea'])).toMatchObject({ baseM: 0 });
    expect(resolveArgs([...area, '--base=-50'])).toMatchObject({ baseM: -50 });
  });
  it('refuses other words', () => {
    expect(() => resolveArgs([...area, '--base', 'deep'])).toThrow(/sea or a height/);
  });
});

describe('--water', () => {
  const area = ['--bounds', '38,140,39,141'];
  it('reads sea, none and a level', () => {
    expect(resolveArgs([...area, '--water', 'sea'])).toMatchObject({ water: 0 });
    expect(resolveArgs([...area, '--water', 'none'])).toMatchObject({ water: false });
    expect(resolveArgs([...area, '--water', '6'])).toMatchObject({ water: 6 });
  });
  it('refuses other words', () => {
    expect(() => resolveArgs([...area, '--water', 'wet'])).toThrow(/sea, none/);
  });
});
