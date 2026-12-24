import { describe, expect, it } from 'vitest';
import {
  formatValidityField,
  isoUtcMinute,
  validityFieldsFor,
  type ValidityEntry,
} from '../validity-interval.js';

const T0 = Date.UTC(2023, 4, 8, 13, 56);
const T1 = Date.UTC(2023, 4, 9, 9, 0);
const T2 = Date.UTC(2023, 5, 1, 0, 15);

describe('memory/validity-interval', () => {
  it('closes each span at the next distinct timestamp for the same key and leaves the newest open', () => {
    const entries: readonly ValidityEntry[] = [
      { key: 'b', timestamp: T1, text: 'later b' },
      { key: 'a', timestamp: T2, text: 'newest a' },
      { key: 'a', timestamp: T0, text: 'oldest a' },
      { key: 'b', timestamp: T1, text: 'same-time b' },
      { key: 'a', timestamp: T1, text: 'middle a' },
    ];
    const annotated = validityFieldsFor(entries);
    expect(annotated.map((entry) => [entry.key, entry.validFrom, entry.validTo])).toEqual([
      ['b', T1, null],
      ['a', T2, null],
      ['a', T0, T1],
      ['b', T1, null],
      ['a', T1, T2],
    ]);
    expect(annotated.map((entry) => entry.text)).toEqual(entries.map((entry) => entry.text));
  });

  it('keeps a single-note key open and tolerates an empty list', () => {
    expect(validityFieldsFor([])).toEqual([]);
    expect(validityFieldsFor([{ key: 'k', timestamp: T0, text: 'only' }])).toEqual([
      { key: 'k', timestamp: T0, text: 'only', validFrom: T0, validTo: null },
    ]);
  });

  it('refuses an empty key or a non-finite timestamp', () => {
    expect(() => validityFieldsFor([{ key: '', timestamp: T0, text: 'x' }])).toThrow(/non-empty string/);
    expect(() => validityFieldsFor([{ key: 'k', timestamp: Number.NaN, text: 'x' }])).toThrow(/finite timestamp/);
    expect(() => validityFieldsFor([{ key: 'k', timestamp: Number.POSITIVE_INFINITY, text: 'x' }])).toThrow(
      /finite timestamp/,
    );
  });

  it('formats timestamps and fields in UTC minutes', () => {
    expect(isoUtcMinute(T0)).toBe('2023-05-08T13:56Z');
    expect(isoUtcMinute(T1)).toBe('2023-05-09T09:00Z');
    expect(isoUtcMinute(T2)).toBe('2023-06-01T00:15Z');
    expect(formatValidityField({ validFrom: T0, validTo: T1 })).toBe(
      'valid_from=2023-05-08T13:56Z,valid_to=2023-05-09T09:00Z',
    );
    expect(formatValidityField({ validFrom: T1, validTo: null })).toBe(
      'valid_from=2023-05-09T09:00Z,valid_to=open',
    );
  });
});
