import { describe, expect, it } from 'vitest';
import { LexicalIndex } from '../lexical-index.js';

describe('lexical index edges', () => {
  it('ignores removal of an unknown id and a missing token', () => {
    const index = new LexicalIndex();
    index.remove('missing');
    expect(index.candidates(['x']).size).toBe(0);
    expect(index.documentFrequency('x')).toBe(0);
    expect(index.averageLength()).toBe(0);
    expect(index.documentCount()).toBe(0);
    expect(index.tokensOf('missing')).toEqual([]);
    expect(index.lengthOf('missing')).toBe(0);
  });

  it('removes postings when a document is replaced or dropped', () => {
    const index = new LexicalIndex();
    index.add('a', 'revenue month');
    index.add('a', 'headcount');
    expect(index.documentFrequency('revenue')).toBe(0);
    expect(index.documentFrequency('headcount')).toBe(1);

    index.remove('a');
    expect(index.documentCount()).toBe(0);
    expect(index.averageLength()).toBe(0);
  });

  it('counts documents and average length', () => {
    const index = new LexicalIndex();
    index.add('a', 'one two');
    index.add('b', 'three');
    expect(index.documentCount()).toBe(2);
    expect(index.averageLength()).toBe(1.5);
    expect(index.lengthOf('a')).toBe(2);
  });

  it('keeps a stemmed posting map beside the surface one and drops both on removal', () => {
    const index = new LexicalIndex();
    index.add('a', 'Researching adoption agencies');
    index.add('b', 'The weather is nice today');

    expect(index.candidates(['research'], 'stem')).toEqual(new Set(['a']));
    expect(index.candidates(['research'], 'surface').size).toBe(0);
    expect(index.documentFrequency('research', 'stem')).toBe(1);
    expect(index.documentFrequency('research')).toBe(0);
    expect(index.tokensOf('a', 'stem')).toEqual(['research', 'adopt', 'agenc']);
    expect(index.tokensOf('a')).toEqual(['researching', 'adoption', 'agencies']);
    expect(index.tokensOf('missing', 'stem')).toEqual([]);
    expect(index.lengthOf('a')).toBe(3);

    index.remove('a');
    expect(index.candidates(['research'], 'stem').size).toBe(0);
    expect(index.documentFrequency('research', 'stem')).toBe(0);
    expect(index.tokensOf('a', 'stem')).toEqual([]);
    expect(index.averageLength()).toBe(3);
  });

  it('builds the stemmed postings on first use and keeps them current afterwards', () => {
    const index = new LexicalIndex();
    index.add('a', 'Researching adoption agencies');
    index.add('b', 'research notes');
    expect(index.candidates(['research'], 'surface')).toEqual(new Set(['b']));

    // First stemmed lookup builds the map from every document already indexed.
    expect(index.candidates(['research'], 'stem')).toEqual(new Set(['a', 'b']));
    expect(index.documentFrequency('research', 'stem')).toBe(2);

    // Documents added or replaced after that lookup are posted under stems as well.
    index.add('c', 'researched reports');
    expect(index.candidates(['research'], 'stem')).toEqual(new Set(['a', 'b', 'c']));
    index.add('b', 'weather');
    expect(index.candidates(['research'], 'stem')).toEqual(new Set(['a', 'c']));
    expect(index.documentFrequency('research', 'stem')).toBe(2);

    // Removal after the lookup drops the document from both maps without leaving stale stems.
    index.remove('c');
    expect(index.candidates(['research'], 'stem')).toEqual(new Set(['a']));
    expect(index.documentFrequency('research', 'stem')).toBe(1);
  });

  it('drops a document removed before the stemmed postings were ever built', () => {
    const index = new LexicalIndex();
    index.add('a', 'Researching adoption agencies');
    index.add('b', 'research notes');
    index.remove('b');
    expect(index.candidates(['research'], 'stem')).toEqual(new Set(['a']));
    expect(index.documentFrequency('research', 'stem')).toBe(1);
    expect(index.tokensOf('b', 'stem')).toEqual([]);
  });
});
