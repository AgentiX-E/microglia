import { describe, expect, it } from 'vitest';
import { storeSourceOf, type StoreSourceInput } from '../store-source.js';

function input(overrides: Partial<StoreSourceInput> = {}): StoreSourceInput {
  return {
    storeFile: '',
    storeWrite: '',
    pinFile: '',
    consolidates: false,
    supportFloor: false,
    ...overrides,
  };
}

describe('which store a dispatch is served from', () => {
  it('builds by default, which is every dispatch before R309', () => {
    // The default has to reproduce the lane's whole history: no file in, no file out.
    expect(storeSourceOf(input())).toEqual({ read: '', write: '' });
  });

  it('writes a built store when it is asked to, with or without a pin', () => {
    // This is how a snapshot is produced: the pin fixes which tasks taught, the write fixes what a later
    // arm will be served, and the pair is what makes the file reproducible rather than merely present.
    expect(storeSourceOf(input({ storeWrite: '/tmp/store.json' }))).toEqual({
      read: '',
      write: '/tmp/store.json',
    });
    expect(storeSourceOf(input({ storeWrite: '/tmp/store.json', pinFile: 'eval/pins/r92-retail.json' }))).toEqual({
      read: '',
      write: '/tmp/store.json',
    });
  });

  it('restores when it is given a file, and builds no learn half', () => {
    expect(storeSourceOf(input({ storeFile: 'eval/stores/r309-retail.json' }))).toEqual({
      read: 'eval/stores/r309-retail.json',
      write: '',
    });
  });

  it('trims, because a hand-set variable carries the whitespace it was typed with', () => {
    expect(storeSourceOf(input({ storeFile: '  eval/stores/r309-retail.json  ' })).read).toBe(
      'eval/stores/r309-retail.json',
    );
    expect(storeSourceOf(input({ storeWrite: '   ' })).write).toBe('');
  });

  it('refuses a dispatch that both restores and writes', () => {
    // The file it writes is not the file it read, so which store its arms were served becomes a question
    // about ordering that no reader of the artefact can answer.
    expect(() =>
      storeSourceOf(input({ storeFile: '/a.json', storeWrite: '/b.json' })),
    ).toThrow(/TAU_STORE_FILE and TAU_STORE_WRITE are both set/);
  });

  it('refuses a pin beside a restored store, because the pin then changed nothing', () => {
    // A variable that changed nothing is worse than an absent one: the next reader credits it with the
    // result. This is the shape a workflow produces by leaving a step-level variable in place.
    expect(() =>
      storeSourceOf(input({ storeFile: '/a.json', pinFile: 'eval/pins/r92-retail.json' })),
    ).toThrow(/a restored store has no learn half/);
  });

  it('refuses a recurrence pass over a restored store', () => {
    // The pass rewrites what it is given, so the served store would be a third one: not the store the
    // other arm was served, and not the store the writer measured.
    expect(() => storeSourceOf(input({ storeFile: '/a.json', consolidates: true }))).toThrow(
      /plus a pass is a third store/,
    );
  });

  it('refuses a support floor over a restored store', () => {
    // The floor retires items, so the result is a subset of the snapshot under a name that says it is the
    // snapshot. A reader comparing two arms' digests would see two happy numbers and two different stores.
    expect(() => storeSourceOf(input({ storeFile: '/a.json', supportFloor: true }))).toThrow(
      /plus a floor is a subset/,
    );
  });

  it('refuses a restored store on a declared-empty arm', () => {
    // The declared-empty arm is the control for having a store. Restoring one would hand the control the
    // treatment and keep the label, which is the one label a decomposition cannot survive.
    expect(() =>
      storeSourceOf(input({ storeFile: '/a.json', declaresEmptyStore: true })),
    ).toThrow(/declared-empty arm/);
    expect(storeSourceOf(input({ storeWrite: '/a.json', declaresEmptyStore: true })).write).toBe('/a.json');
  });

  it('allows a pass and a floor on a built store, which is how the committed one was produced', () => {
    expect(
      storeSourceOf(input({ storeWrite: '/a.json', consolidates: true, supportFloor: true })),
    ).toEqual({ read: '', write: '/a.json' });
  });
});

describe('a variable a shell never set', () => {
  it('reads an absent variable as absent rather than as the word "undefined"', () => {
    // The driver reads `process.env.X`, which is `undefined` for an unset variable. A resolver that
    // stringified it would build a path named "undefined" and refuse a dispatch for a file nobody named.
    expect(storeSourceOf({ consolidates: false, supportFloor: false })).toEqual({ read: '', write: '' });
  });
});
