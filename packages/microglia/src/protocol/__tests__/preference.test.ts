/**
 * Preference pairs: canonical identity, position swap, annotation resolution, blinding and
 * seeded anchor sampling. Every throw is asserted with its error code.
 */
import { describe, expect, it } from 'vitest';
import { MicrogliaError } from '../errors.js';
import {
  PREFERENCE_PAIR_SCHEMA,
  blindPair,
  normalisePreferencePair,
  pairKey,
  positionSwapped,
  resolveAnnotation,
  resolveBlindChoice,
  sampleWithAnchors,
  type PreferencePair,
} from '../preference.js';

function minimal(): PreferencePair {
  return normalisePreferencePair({
    task: 'summarise the paragraph',
    a: 'run-a',
    b: 'run-b',
    outcome: 'a',
  });
}

function full(): PreferencePair {
  return normalisePreferencePair({
    task: 'summarise the paragraph',
    a: 'run-a',
    b: 'run-b',
    outcome: 'b',
    criterion: 'factual accuracy',
    group: 'group-1',
    annotators: [
      { rater: 'r1', choice: 'a', at: 10 },
      { rater: 'r2', choice: 'b', at: 11 },
    ],
    adjudicator: { rater: 'r3', choice: 'b', at: 12, reason: 'closer to the source' },
  });
}

function invalid(fn: () => unknown): MicrogliaError {
  try {
    fn();
  } catch (error) {
    expect(error).toBeInstanceOf(MicrogliaError);
    return error as MicrogliaError;
  }
  throw new Error('expected a throw');
}

describe('pair identity and normalisation', () => {
  it('pins the schema name', () => {
    expect(PREFERENCE_PAIR_SCHEMA).toBe('microglia.preference-pair/1');
  });

  it('derives a deterministic id from task, candidates and criterion', () => {
    const first = pairKey('t', 'a', 'b');
    expect(first).toBe(pairKey('t', 'a', 'b'));
    expect(first).not.toBe(pairKey('t', 'a', 'b', 'criterion'));
    expect(first).not.toBe(pairKey('t', 'b', 'a'));
  });

  it('normalises a minimal pair and stamps the schema and pairId', () => {
    const pair = minimal();
    expect(pair.schema).toBe(PREFERENCE_PAIR_SCHEMA);
    expect(pair.pairId).toBe(pairKey('summarise the paragraph', 'run-a', 'run-b'));
    expect(pair.criterion).toBeUndefined();
    expect(pair.group).toBeUndefined();
    expect(pair.annotators).toBeUndefined();
    expect(pair.adjudicator).toBeUndefined();
  });

  it('accepts a fully annotated pair and an explicit matching pairId and schema', () => {
    const id = pairKey('task', 'a', 'b', 'faithfulness');
    const pair = normalisePreferencePair({
      schema: PREFERENCE_PAIR_SCHEMA,
      pairId: id,
      task: 'task',
      a: 'a',
      b: 'b',
      outcome: 'a',
      criterion: 'faithfulness',
      group: 'g',
      annotators: [{ rater: 'r1', choice: 'tie', at: 1 }],
      adjudicator: { rater: 'r2', choice: 'a', at: 2 },
    });
    expect(pair.pairId).toBe(id);
    expect(pair.annotators).toHaveLength(1);
    expect(pair.adjudicator).toEqual({ rater: 'r2', choice: 'a', at: 2 });
  });

  it('redacts free text and trims a blank criterion away', () => {
    const redacted = normalisePreferencePair({
      task: 'task',
      a: 'a',
      b: 'b',
      outcome: 'tie',
      criterion: 'contact me at user@example.com',
    });
    expect(redacted.criterion).toBe('contact me at [email]');
    const blank = normalisePreferencePair({
      task: 'task',
      a: 'a',
      b: 'b',
      outcome: 'tie',
      criterion: '   ',
    });
    expect(blank.criterion).toBeUndefined();
  });

  it('keeps an adjudicator reason when non-blank and drops it when blank', () => {
    const withReason = full();
    expect(withReason.adjudicator?.reason).toBe('closer to the source');
    const blank = normalisePreferencePair({
      task: 't',
      a: 'a',
      b: 'b',
      outcome: 'b',
      adjudicator: { rater: 'r3', choice: 'b', at: 1, reason: '  ' },
    });
    expect(blank.adjudicator).toEqual({ rater: 'r3', choice: 'b', at: 1 });
  });

  it('refuses malformed pairs with MG_E_INVALID_SIGNAL', () => {
    expect(invalid(() => normalisePreferencePair(null)).code).toBe('MG_E_INVALID_SIGNAL');
    expect(invalid(() => normalisePreferencePair({ ...minimal(), schema: 'x' })).message).toContain('schema must be');
    expect(invalid(() => normalisePreferencePair({ ...minimal(), task: '' })).message).toContain('task must be');
    expect(invalid(() => normalisePreferencePair({ ...minimal(), a: 'x'.repeat(129) })).message).toContain('a must be');
    expect(invalid(() => normalisePreferencePair({ ...minimal(), b: 'run-a' })).message).toContain('two distinct candidates');
    expect(invalid(() => normalisePreferencePair({ ...minimal(), outcome: 'x' })).message).toContain('outcome must be');
    expect(invalid(() => normalisePreferencePair({ ...minimal(), criterion: 5 })).message).toContain('criterion must be a string');
    expect(invalid(() => normalisePreferencePair({ ...minimal(), criterion: 'x'.repeat(121) })).message).toContain('at most 120');
    expect(invalid(() => normalisePreferencePair({ ...minimal(), group: '' })).message).toContain('group must be');
    expect(invalid(() => normalisePreferencePair({ ...minimal(), annotators: 'r' })).message).toContain('annotators must be an array');
    expect(invalid(() => normalisePreferencePair({ ...minimal(), pairId: 'other' })).message).toContain('pairId does not match');
  });

  it('refuses malformed annotations and adjudications inside a pair', () => {
    expect(invalid(() => normalisePreferencePair({
      ...minimal(),
      annotators: ['r1'],
    })).message).toContain('annotators[0] must be an object');
    expect(invalid(() => normalisePreferencePair({
      ...minimal(),
      annotators: [{ rater: 'r1', choice: 'x', at: 1 }],
    })).message).toContain('choice must be a, b or tie');
    expect(invalid(() => normalisePreferencePair({
      ...minimal(),
      annotators: [{ rater: 'r1', choice: 'a', at: Number.NaN }],
    })).message).toContain('at must be a finite number');
    expect(invalid(() => normalisePreferencePair({
      ...minimal(),
      annotators: [
        { rater: 'r1', choice: 'a', at: 1 },
        { rater: 'r1', choice: 'b', at: 2 },
      ],
    })).message).toContain('appears twice');
    expect(invalid(() => normalisePreferencePair({ ...minimal(), adjudicator: 'r3' })).message).toContain('adjudicator must be an object');
    expect(invalid(() => normalisePreferencePair({
      ...minimal(),
      adjudicator: { rater: 'r3', choice: 'tie', at: 1 },
    })).message).toContain('choice must be a or b');
    expect(invalid(() => normalisePreferencePair({
      ...minimal(),
      adjudicator: { rater: 'r3', choice: 'a', at: 1, reason: 4 },
    })).message).toContain('reason must be a string');
  });
});

describe('positionSwapped', () => {
  it('swaps candidates, flips the outcome and labels, and recomputes the id', () => {
    const pair = full();
    const swapped = positionSwapped(pair);
    expect(swapped.a).toBe(pair.b);
    expect(swapped.b).toBe(pair.a);
    expect(swapped.outcome).toBe('a');
    expect(swapped.criterion).toBe('factual accuracy');
    expect(swapped.group).toBe('group-1');
    expect(swapped.pairId).toBe(pairKey(pair.task, pair.b, pair.a, pair.criterion));
    expect(swapped.annotators).toEqual([
      { rater: 'r1', choice: 'b', at: 10 },
      { rater: 'r2', choice: 'a', at: 11 },
    ]);
    expect(swapped.adjudicator?.choice).toBe('a');
  });

  it('keeps a tie annotation label as tie when the pair is swapped', () => {
    const tieAnnotated = normalisePreferencePair({
      task: 't',
      a: 'a',
      b: 'b',
      outcome: 'tie',
      annotators: [{ rater: 'r1', choice: 'tie', at: 1 }],
    });
    expect(positionSwapped(tieAnnotated).annotators?.[0]?.choice).toBe('tie');
  });

  it('keeps tie and abstain outcomes unchanged and survives an absent criterion', () => {
    const tie: PreferencePair = { ...minimal(), outcome: 'tie' };
    expect(positionSwapped(tie).outcome).toBe('tie');
    const abstain: PreferencePair = { ...minimal(), outcome: 'abstain' };
    expect(positionSwapped(abstain).outcome).toBe('abstain');
    const plain = positionSwapped(tie);
    expect(plain.criterion).toBeUndefined();
    expect(plain.annotators).toBeUndefined();
    expect(plain.adjudicator).toBeUndefined();
  });

  it('is an involution on a pair with annotations', () => {
    const once = positionSwapped(full());
    const twice = positionSwapped(once);
    expect(twice).toEqual(full());
  });
});

describe('resolveAnnotation', () => {
  it('accepts unanimous agreement as a label', () => {
    const resolution = resolveAnnotation([
      { rater: 'r1', choice: 'a', at: 1 },
      { rater: 'r2', choice: 'a', at: 2 },
    ]);
    expect(resolution).toEqual({ outcome: 'a', rule: 'unanimous' });
    expect(
      resolveAnnotation([
        { rater: 'r1', choice: 'tie', at: 1 },
        { rater: 'r2', choice: 'tie', at: 2 },
      ]),
    ).toEqual({ outcome: 'tie', rule: 'unanimous' });
  });

  it('resolves a disagreement only through a third adjudicator', () => {
    const ratings = [
      { rater: 'r1', choice: 'a', at: 1 },
      { rater: 'r2', choice: 'b', at: 2 },
    ];
    expect(resolveAnnotation(ratings)).toEqual({ outcome: 'abstain', rule: 'abstain' });
    expect(resolveAnnotation(ratings, { rater: 'r3', choice: 'b', at: 3 })).toEqual({
      outcome: 'b',
      rule: 'adjudicated',
    });
  });

  it('refuses fewer or more than two ratings, duplicate raters and an interested adjudicator', () => {
    expect(invalid(() => resolveAnnotation([])).message).toContain('Two independent annotations');
    expect(invalid(() => resolveAnnotation('x')).message).toContain('Two independent annotations');
    expect(invalid(() => resolveAnnotation([
      { rater: 'r1', choice: 'a', at: 1 },
      { rater: 'r1', choice: 'b', at: 2 },
    ])).message).toContain('two raters');
    expect(invalid(() => resolveAnnotation(
      [
        { rater: 'r1', choice: 'a', at: 1 },
        { rater: 'r2', choice: 'b', at: 2 },
      ],
      { rater: 'r1', choice: 'a', at: 3 },
    )).message).toContain('third rater');
  });
});

describe('blindPair and resolveBlindChoice', () => {
  it('is deterministic for a seed and exposes both positions across seeds', () => {
    const pair = { pairId: 'p1', a: 'left-candidate', b: 'right-candidate' };
    const first = blindPair(pair, 1);
    expect(blindPair(pair, 1)).toEqual(first);
    expect(first.left === 'left-candidate' || first.left === 'right-candidate').toBe(true);
    let swappedCount = 0;
    const total = 400;
    for (let seed = 0; seed < total; seed += 1) {
      if (blindPair(pair, seed).swapped) swappedCount += 1;
    }
    expect(swappedCount).toBeGreaterThan(total * 0.35);
    expect(swappedCount).toBeLessThan(total * 0.65);
  });

  it('maps each slot back to the original candidate role in both orientations', () => {
    const nonSwapped = { left: 'x', right: 'y', swapped: false };
    const swapped = { left: 'y', right: 'x', swapped: true };
    expect(resolveBlindChoice(nonSwapped, 'left')).toBe('a');
    expect(resolveBlindChoice(nonSwapped, 'right')).toBe('b');
    expect(resolveBlindChoice(swapped, 'left')).toBe('b');
    expect(resolveBlindChoice(swapped, 'right')).toBe('a');
  });

  it('refuses a non-finite seed', () => {
    expect(invalid(() => blindPair({ pairId: 'p', a: 'a', b: 'b' }, Number.NaN)).code).toBe('MG_E_INVALID_SIGNAL');
  });
});

describe('sampleWithAnchors', () => {
  function pool(count: number): PreferencePair[] {
    return Array.from({ length: count }, (_, index) =>
      normalisePreferencePair({
        task: `task-${index}`,
        a: `a-${index}`,
        b: `b-${index}`,
        outcome: index % 2 === 0 ? 'a' : 'b',
      }),
    );
  }

  it('selects exactly n pairs with the planned anchor share, independent of input order', () => {
    const pairs = pool(20);
    const sample = sampleWithAnchors(pairs, 10, { anchorShare: 0.2, seed: 7 });
    expect(sample.selected).toHaveLength(10);
    expect(sample.anchors).toBe(2);
    expect(new Set(sample.selected.map((pair) => pair.pairId)).size).toBe(10);
    const reversed = sampleWithAnchors([...pairs].reverse(), 10, { anchorShare: 0.2, seed: 7 });
    expect(reversed.selected.map((pair) => pair.pairId)).toEqual(sample.selected.map((pair) => pair.pairId));
    expect(reversed.anchors).toBe(2);
  });

  it('handles zero anchors, all anchors and an empty request', () => {
    const pairs = pool(6);
    const none = sampleWithAnchors(pairs, 4, { seed: 1 });
    expect(none.anchors).toBe(0);
    expect(none.selected).toHaveLength(4);
    const all = sampleWithAnchors(pairs, 4, { anchorShare: 1, seed: 1 });
    expect(all.anchors).toBe(4);
    expect(sampleWithAnchors(pairs, 0, { anchorShare: 0.5, seed: 1 })).toEqual({
      selected: [],
      anchors: 0,
    });
  });

  it('refuses invalid counts, shares, seeds and duplicate pair ids', () => {
    const pairs = pool(3);
    expect(invalid(() => sampleWithAnchors(pairs, -1, { seed: 1 })).message).toContain('n must be a non-negative integer');
    expect(invalid(() => sampleWithAnchors(pairs, 1.5, { seed: 1 })).message).toContain('n must be a non-negative integer');
    expect(invalid(() => sampleWithAnchors(pairs, 4, { seed: 1 })).message).toContain('must not exceed the pool');
    expect(invalid(() => sampleWithAnchors(pairs, 1, { seed: Number.POSITIVE_INFINITY })).message).toContain('seed must be a finite number');
    expect(invalid(() => sampleWithAnchors(pairs, 1, { anchorShare: -0.1, seed: 1 })).message).toContain('anchorShare must be between 0 and 1');
    expect(invalid(() => sampleWithAnchors(pairs, 1, { anchorShare: 1.1, seed: 1 })).message).toContain('anchorShare must be between 0 and 1');
    expect(invalid(() => sampleWithAnchors([...pairs, pairs[0]!], 1, { seed: 1 })).message).toContain('duplicate pair ids');
  });
});
