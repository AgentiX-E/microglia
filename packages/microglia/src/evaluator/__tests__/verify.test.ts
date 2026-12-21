/**
 * Verification: declared edits applied deterministically, M (digest re-application), G (sign test
 * with slice-harm refusal), seeded disjoint splits, and the k-th alpha-spending validation.
 */
import { describe, expect, it } from 'vitest';
import {
  EVALUATOR_PROGRAM_SCHEMA,
  type EvaluatorProgram,
} from '../../protocol/evaluator-program.js';
import {
  PREFERENCE_PAIR_SCHEMA,
  normalisePreferencePair,
  pairKey,
  type PreferencePair,
} from '../../protocol/preference.js';
import type { DeclaredEdit, SplitRecord } from '../../protocol/evaluator-trace.js';
import type { CandidateObservation } from '../score.js';
import {
  applyDeclaredEdit,
  checkEffectiveness,
  checkImplementation,
  judgePair,
  pairMoves,
  splitDigestOf,
  splitOverlap,
  splitPairs,
  validateCandidate,
} from '../verify.js';

function seed(): EvaluatorProgram {
  return {
    schema: EVALUATOR_PROGRAM_SCHEMA,
    id: 'verify-fixture',
    promptVersion: 'prompt/1',
    sheet: [{ id: 'lang', definition: 'task language', values: ['en', 'fr'] }],
    groups: [
      {
        id: 'g',
        fields: [
          {
            id: 'accuracy',
            definition: 'accurate?',
            values: ['high', 'mid', 'low'],
            ordered: true,
            direction: 'higher-better',
            na: true,
          },
          { id: 'style', definition: 'style?', values: ['good', 'bad'], na: true },
          { id: 'tone', definition: 'tone?', values: ['good', 'bad'], na: true },
          { id: 'strict', definition: 'strict?', values: ['ok', 'bad'] },
        ],
      },
      { id: 'h', fields: [{ id: 'spare', definition: 'spare?', values: ['a', 'b'] }] },
    ],
    rules: [
      { field: 'accuracy', utilities: { high: 2, mid: 1 } },
      { field: 'style', utilities: { good: 1, bad: -1 } },
      { field: 'strict', utilities: { ok: 1, bad: -1 } },
    ],
    retired: [],
  };
}

/** The seed with accuracy.low set to 3: fixes "outcome a" low-accuracy pairs and breaks some b pairs. */
function improved(): EvaluatorProgram {
  const applied = applyDeclaredEdit(seed(), {
    kind: 'change-utility',
    field: 'accuracy',
    value: 'low',
    utility: 3,
  });
  if (!applied.ok) throw new Error(applied.detail);
  return applied.program;
}

let counter = 0;

function pair(over: Partial<{ task: string; a: string; b: string; outcome: 'a' | 'b' | 'tie' | 'abstain'; criterion: string }> = {}): PreferencePair {
  counter += 1;
  const task = over.task ?? `task-${String(counter)}`;
  const a = over.a ?? `a-${String(counter)}`;
  const b = over.b ?? `b-${String(counter)}`;
  const criterion = over.criterion;
  return normalisePreferencePair({
    schema: PREFERENCE_PAIR_SCHEMA,
    pairId: pairKey(task, a, b, criterion),
    task,
    a,
    b,
    outcome: over.outcome ?? 'a',
    ...(criterion === undefined ? {} : { criterion }),
  });
}

function obs(
  candidate: string,
  accuracy: string,
  style: string,
  sheet: Record<string, string> = { lang: 'en' },
): CandidateObservation {
  return {
    candidate,
    sheet,
    observations: [
      { field: 'accuracy', value: accuracy },
      { field: 'style', value: style },
    ],
  };
}

/** Before: a loses (a=low0+bad-1=-1, b=mid1+bad-1=0); after low=3: a wins (2 vs 0). */
function improvedPair(over: Partial<{ task: string; criterion: string }> = {}): {
  pair: PreferencePair;
  observations: readonly CandidateObservation[];
} {
  const p = pair({
    outcome: 'a',
    ...(over.task === undefined ? {} : { task: over.task }),
    ...(over.criterion === undefined ? {} : { criterion: over.criterion }),
  });
  return { pair: p, observations: [obs(p.a, 'low', 'bad'), obs(p.b, 'mid', 'bad')] };
}

/** Before: b wins (a=0+1=1, b=1+1=2); after low=3: a wins (4 vs 2). */
function regressedPair(over: Partial<{ task: string; criterion: string }> = {}): {
  pair: PreferencePair;
  observations: readonly CandidateObservation[];
} {
  const p = pair({
    outcome: 'b',
    ...(over.task === undefined ? {} : { task: over.task }),
    ...(over.criterion === undefined ? {} : { criterion: over.criterion }),
  });
  return { pair: p, observations: [obs(p.a, 'low', 'good'), obs(p.b, 'mid', 'good')] };
}

/** Always correct before and after. */
function neutralPair(): { pair: PreferencePair; observations: readonly CandidateObservation[] } {
  const p = pair({ outcome: 'b' });
  return { pair: p, observations: [obs(p.a, 'mid', 'bad'), obs(p.b, 'high', 'bad')] };
}

function pool(entries: readonly { pair: PreferencePair; observations: readonly CandidateObservation[] }[]): {
  pairs: PreferencePair[];
  observations: Map<string, readonly CandidateObservation[]>;
} {
  return {
    pairs: entries.map((entry) => entry.pair),
    observations: new Map(entries.map((entry) => [entry.pair.pairId, entry.observations])),
  };
}

describe('applyDeclaredEdit', () => {
  it('changes a utility on the unique rule for a field', () => {
    const applied = applyDeclaredEdit(seed(), {
      kind: 'change-utility',
      field: 'accuracy',
      value: 'low',
      utility: 3,
    });
    expect(applied.ok).toBe(true);
    if (applied.ok) expect(applied.program.rules[0]?.utilities).toEqual({ high: 2, mid: 1, low: 3 });
  });

  it('adds a rule for a declared field without one', () => {
    const applied = applyDeclaredEdit(seed(), {
      kind: 'add-rule',
      rule: { field: 'tone', utilities: { good: 2, bad: -2 }, tier: 'additive' },
    });
    expect(applied.ok).toBe(true);
    if (applied.ok) expect(applied.program.rules).toHaveLength(4);
  });

  it('adds a field to an existing group together with its rule', () => {
    const applied = applyDeclaredEdit(seed(), {
      kind: 'add-field',
      group: 'g',
      field: { id: 'clarity', definition: 'clear?', values: ['yes', 'no'], na: true },
      rule: { field: 'clarity', utilities: { yes: 1, no: -1 } },
    });
    expect(applied.ok).toBe(true);
    if (applied.ok) {
      expect(applied.program.groups[0]?.fields.map((field) => field.id)).toContain('clarity');
      expect(applied.program.rules.at(-1)?.field).toBe('clarity');
    }
  });

  it('retires a field and drops its rule and field declaration', () => {
    const applied = applyDeclaredEdit(seed(), { kind: 'retire', id: 'strict', reason: 'no signal' });
    expect(applied.ok).toBe(true);
    if (applied.ok) {
      expect(applied.program.groups[0]?.fields.map((field) => field.id)).not.toContain('strict');
      expect(applied.program.rules.map((rule) => rule.field)).not.toContain('strict');
      expect(applied.program.retired).toEqual([{ id: 'strict', kind: 'field', reason: 'no signal' }]);
    }
  });

  it('fixes utilities without changing the tier when no tier is declared', () => {
    const applied = applyDeclaredEdit(seed(), {
      kind: 'fix',
      field: 'style',
      utilities: { good: 2, bad: -2 },
    });
    expect(applied.ok).toBe(true);
    if (applied.ok) {
      expect(applied.program.rules[1]).toEqual({
        field: 'style',
        utilities: { good: 2, bad: -2 },
      });
    }
  });

  it('fixes utilities and tier of an existing rule', () => {
    const applied = applyDeclaredEdit(seed(), {
      kind: 'fix',
      field: 'style',
      utilities: { good: 2, bad: -2 },
      tier: 'decisive',
    });
    expect(applied.ok).toBe(true);
    if (applied.ok) {
      expect(applied.program.rules[1]).toEqual({
        field: 'style',
        utilities: { good: 2, bad: -2 },
        tier: 'decisive',
      });
    }
  });

  it('refuses an invalid base program', () => {
    const broken = { ...seed(), schema: 'wrong' } as unknown as EvaluatorProgram;
    const applied = applyDeclaredEdit(broken, { kind: 'retire', id: 'strict', reason: 'r' });
    expect(applied).toEqual({
      ok: false,
      detail: expect.stringContaining('base program is invalid'),
    });
  });

  it('refuses edits with ambiguous or unknown targets', () => {
    const missing = applyDeclaredEdit(seed(), { kind: 'change-utility', field: 'tone', value: 'good', utility: 1 });
    expect(missing.ok).toBe(false);
    if (!missing.ok) expect(missing.detail).toContain('must have exactly one rule, found 0');
    const missingFix = applyDeclaredEdit(seed(), { kind: 'fix', field: 'tone', utilities: { good: 1 } });
    expect(missingFix.ok).toBe(false);
    if (!missingFix.ok) expect(missingFix.detail).toContain('must have exactly one rule');
    const group = applyDeclaredEdit(seed(), {
      kind: 'add-field',
      group: 'ghost',
      field: { id: 'x', definition: 'x', values: ['a', 'b'] },
      rule: { field: 'x', utilities: { a: 1 } },
    });
    expect(group).toEqual({ ok: false, detail: 'group ghost is not declared' });
    const retired = applyDeclaredEdit(seed(), { kind: 'retire', id: 'ghost', reason: 'r' });
    expect(retired).toEqual({ ok: false, detail: 'field ghost is not live' });
  });

  it('returns validator issues when the edited program would be invalid', () => {
    const value = applyDeclaredEdit(seed(), {
      kind: 'change-utility',
      field: 'accuracy',
      value: 'unknown',
      utility: 1,
    });
    expect(value.ok).toBe(false);
    if (!value.ok) expect(value.detail).toContain('unknown');
    const duplicate = applyDeclaredEdit(seed(), {
      kind: 'add-rule',
      rule: { field: 'accuracy', utilities: { high: 1 } },
    });
    expect(duplicate.ok).toBe(false);
    if (!duplicate.ok) expect(duplicate.detail).toContain('duplicate rule');
  });
});

describe('checkImplementation', () => {
  const edit: DeclaredEdit = { kind: 'change-utility', field: 'accuracy', value: 'low', utility: 3 };

  it('passes when re-applying the declared edit reproduces the produced program', () => {
    const record = checkImplementation(seed(), improved(), edit);
    expect(record.kind).toBe('M');
    expect(record.implemented).toBe(true);
    expect(record.beforeDigest).not.toBe(record.afterDigest);
    expect(record.refs).toHaveLength(2);
    expect(record.detail).toContain('reproduces the produced digest');
  });

  it('fails on an invalid before or produced program', () => {
    const bad = { ...seed(), schema: 'wrong' } as unknown as EvaluatorProgram;
    const beforeBad = checkImplementation(bad, seed(), edit);
    expect(beforeBad.implemented).toBe(false);
    expect(beforeBad.detail).toContain('before program is invalid');
    const producedBad = checkImplementation(seed(), bad, edit);
    expect(producedBad.implemented).toBe(false);
    expect(producedBad.detail).toContain('produced program is invalid');
  });

  it('fails when the edit does not apply, does not match, or changes nothing', () => {
    const notApplicable = checkImplementation(seed(), improved(), {
      kind: 'change-utility',
      field: 'ghost',
      value: 'low',
      utility: 3,
    });
    expect(notApplicable.implemented).toBe(false);
    expect(notApplicable.detail).toContain('declared edit does not apply');

    const other = applyDeclaredEdit(seed(), { kind: 'change-utility', field: 'style', value: 'good', utility: 5 });
    expect(other.ok).toBe(true);
    const mismatch = checkImplementation(seed(), other.ok ? other.program : seed(), edit);
    expect(mismatch.implemented).toBe(false);
    expect(mismatch.detail).toContain('declared edit yields');

    const noop = checkImplementation(seed(), seed(), {
      kind: 'change-utility',
      field: 'accuracy',
      value: 'mid',
      utility: 1,
    });
    expect(noop.implemented).toBe(false);
    expect(noop.detail).toContain('leaves the program unchanged');
  });
});

describe('splitPairs and splitOverlap', () => {
  const entries = Array.from({ length: 12 }, () => neutralPair());
  const pairs = entries.map((entry) => entry.pair);

  it('assigns exact disjoint sizes deterministically and ignores input order', () => {
    const record = splitPairs(pairs, { fit: 4, check: 4, confirm: 3 }, 7);
    expect(record.schema).toBe('microglia.evaluator-splits/1');
    expect(record.fit.ids).toHaveLength(4);
    expect(record.check.ids).toHaveLength(4);
    expect(record.confirm.ids).toHaveLength(3);
    expect(record.unused).toBe(1);
    expect(splitOverlap(record)).toEqual([]);
    const reversed = splitPairs([...pairs].reverse(), { fit: 4, check: 4, confirm: 3 }, 7);
    expect(reversed).toEqual(record);
    expect(record.fit.digest).toBe(splitDigestOf('FIT', record.fit.ids, 7));
    expect(record.check.digest).not.toBe(record.fit.digest);
  });

  it('refuses invalid sizes, over-allocation, duplicate ids and non-finite seeds', () => {
    expect(() => splitPairs(pairs, { fit: -1, check: 0, confirm: 0 }, 1)).toThrow(/non-negative integer/);
    expect(() => splitPairs(pairs, { fit: 1.5, check: 0, confirm: 0 }, 1)).toThrow(/non-negative integer/);
    expect(() => splitPairs(pairs, { fit: 5, check: 5, confirm: 5 }, 1)).toThrow(/only 12 are available/);
    expect(() => splitPairs(pairs, { fit: 1, check: 0, confirm: 0 }, Number.NaN)).toThrow(/finite number/);
    expect(() => splitPairs([...pairs, pairs[0] as PreferencePair], { fit: 1, check: 1, confirm: 1 }, 1)).toThrow(
      /duplicate pairId/,
    );
  });

  it('reports overlapping ids', () => {
    const record = splitPairs(pairs, { fit: 4, check: 4, confirm: 3 }, 7);
    const damaged: SplitRecord = {
      ...record,
      check: { ...record.check, ids: [...record.check.ids, record.fit.ids[0] as string] },
    };
    expect(splitOverlap(damaged)).toEqual([record.fit.ids[0]]);
  });
});

describe('judgePair and pairMoves', () => {
  it('scores correct, wrong and abstain, and refuses malformed input', () => {
    const good = improvedPair();
    const noRule = seed();
    expect(judgePair(noRule, good.pair, new Map([[good.pair.pairId, good.observations]]))).toBe('wrong');
    expect(judgePair(improved(), good.pair, new Map([[good.pair.pairId, good.observations]]))).toBe('correct');
    const tie = pair({ outcome: 'tie' });
    expect(judgePair(noRule, tie, new Map())).toBe('abstain');
    const missing = pair({ outcome: 'a' });
    expect(judgePair(noRule, missing, new Map())).toBe('abstain');
    const incomplete = { ...missing, a: 'x', b: 'y' };
    expect(
      judgePair(noRule, incomplete, new Map([[incomplete.pairId, [obs('x', 'high', 'good')]]])),
    ).toBe('abstain');
    const broken = { ...seed(), schema: 'wrong' } as unknown as EvaluatorProgram;
    expect(() => judgePair(broken, good.pair, new Map([[good.pair.pairId, good.observations]]))).toThrow(
      /schema must be/,
    );
    const undeclared: CandidateObservation[] = [
      { candidate: good.pair.a, sheet: { lang: 'en' }, observations: [{ field: 'ghost', value: 'x' }] },
      obs(good.pair.b, 'mid', 'bad'),
    ];
    expect(judgePair(seed(), good.pair, new Map([[good.pair.pairId, undeclared]]))).toBe('wrong');
    const malformed: CandidateObservation[] = [
      { candidate: good.pair.a, sheet: { lang: 'en' }, observations: [{ field: 'accuracy', value: 'bogus' }] },
      obs(good.pair.b, 'mid', 'bad'),
    ];
    expect(() => judgePair(seed(), good.pair, new Map([[good.pair.pairId, malformed]]))).toThrow(
      /accuracy/,
    );
    const noGroups = { ...seed(), groups: undefined } as unknown as EvaluatorProgram;
    expect(() => judgePair(noGroups, good.pair, new Map([[good.pair.pairId, good.observations]]))).toThrow(
      /schema|groups/,
    );
  });

  it('treats a margin inside the tie tolerance as wrong', () => {
    const p = pair({ outcome: 'a' });
    const observations = new Map([[p.pairId, [obs(p.a, 'mid', 'good'), obs(p.b, 'mid', 'bad')]]]);
    expect(judgePair(seed(), p, observations, 0)).toBe('correct');
    expect(judgePair(seed(), p, observations, 5)).toBe('wrong');
  });

  it('counts improved, regressed and total moves', () => {
    const entries = [improvedPair(), improvedPair(), regressedPair(), neutralPair()];
    const data = pool(entries);
    expect(pairMoves(seed(), improved(), data.pairs, data.observations)).toEqual({
      total: 4,
      improved: 2,
      regressed: 1,
      moved: 3,
    });
    const abstaining = pair({ outcome: 'a' });
    const withAbstain = pairMoves(
      seed(),
      improved(),
      [...data.pairs, abstaining],
      data.observations,
    );
    expect(withAbstain.total).toBe(4);
    expect(() => pairMoves(seed(), improved(), data.pairs, data.observations, -1)).toThrow(
      /tieTolerance must be/,
    );
  });
});

describe('checkEffectiveness', () => {
  const splitDigest = 'check-digest';

  it('passes on a significant gain with no harmed slice', () => {
    const entries = [improvedPair(), improvedPair(), improvedPair(), improvedPair(), improvedPair(), neutralPair()];
    const data = pool(entries);
    const record = checkEffectiveness({
      before: seed(),
      after: improved(),
      pairs: data.pairs,
      observations: data.observations,
      splitDigest,
      slices: [{ id: 'all' }],
    });
    expect(record.passed).toBe(true);
    expect(record.kind).toBe('G');
    expect(record.split).toBe('CHECK');
    expect(record.gain).toBeCloseTo(5 / 6, 12);
    expect(record.signP).toBeCloseTo(1 / 32, 12);
    expect(record.slices[0]).toMatchObject({ slice: 'all', total: 6, improved: 5, regressed: 0, harmed: false });
    expect(record.slices[0]?.refs).toHaveLength(6);
    expect(record.refs).toEqual([{ split: 'CHECK', id: 'CHECK', digest: splitDigest }]);
  });

  it('fails with no comparable pairs, with too few moves, and when the sign test is not significant', () => {
    const empty = checkEffectiveness({
      before: seed(),
      after: improved(),
      pairs: [],
      observations: new Map(),
      splitDigest,
    });
    expect(empty.passed).toBe(false);
    expect(empty.gain).toBe(0);
    expect(empty.detail).toContain('harmed slices none');

    const one = pool([improvedPair(), neutralPair()]);
    const few = checkEffectiveness({
      before: seed(),
      after: improved(),
      pairs: one.pairs,
      observations: one.observations,
      splitDigest,
      minMoved: 2,
    });
    expect(few.passed).toBe(false);

    const noisy = pool([improvedPair(), improvedPair(), regressedPair()]);
    const test = checkEffectiveness({
      before: seed(),
      after: improved(),
      pairs: noisy.pairs,
      observations: noisy.observations,
      splitDigest,
    });
    expect(test.improved).toBe(2);
    expect(test.regressed).toBe(1);
    expect(test.signP).toBeCloseTo(0.5, 12);
    expect(test.passed).toBe(false);
  });

  it('fails when a declared slice is significantly harmed', () => {
    const entries = [
      improvedPair(),
      improvedPair(),
      improvedPair(),
      improvedPair(),
      improvedPair(),
      improvedPair(),
      regressedPair({ task: 'hard' }),
      regressedPair({ task: 'hard' }),
      regressedPair({ task: 'hard' }),
      regressedPair({ task: 'hard' }),
      regressedPair({ task: 'hard' }),
      regressedPair({ task: 'hard', criterion: 'c' }),
      regressedPair({ task: 'other', criterion: 'c' }),
      regressedPair({ task: 'other', criterion: 'c' }),
      regressedPair({ task: 'other', criterion: 'c' }),
      regressedPair({ task: 'other', criterion: 'c' }),
    ];
    const data = pool(entries);
    const record = checkEffectiveness({
      before: seed(),
      after: improved(),
      pairs: data.pairs,
      observations: data.observations,
      splitDigest,
      slices: [
        { id: 'hard', task: 'hard' },
        { id: 'hard-criterion', criterion: 'c' },
        { id: 'none', task: 'absent' },
      ],
    });
    expect(record.slices.find((slice) => slice.slice === 'hard')).toMatchObject({
      total: 6,
      regressed: 6,
      harmed: true,
    });
    expect(record.slices.find((slice) => slice.slice === 'hard-criterion')).toMatchObject({
      total: 5,
      regressed: 5,
      harmed: true,
    });
    expect(record.passed).toBe(false);
    expect(record.detail).toContain('harmed slices hard, hard-criterion');
  });

  it('does not call a small noisy dip harm, and refuses duplicate slices and invalid options', () => {
    const entries = [
      improvedPair(),
      improvedPair(),
      improvedPair(),
      improvedPair(),
      improvedPair(),
      regressedPair({ task: 'hard' }),
    ];
    const data = pool(entries);
    const slice = checkEffectiveness({
      before: seed(),
      after: improved(),
      pairs: data.pairs,
      observations: data.observations,
      splitDigest,
      slices: [{ id: 'hard', task: 'hard' }],
    });
    expect(slice.slices[0]).toMatchObject({ delta: -1, harmed: false });
    expect(() =>
      checkEffectiveness({
        before: seed(),
        after: improved(),
        pairs: data.pairs,
        observations: data.observations,
        splitDigest,
        slices: [{ id: 'x' }, { id: 'x' }],
      }),
    ).toThrow(/declared twice/);
    expect(() =>
      checkEffectiveness({
        before: seed(),
        after: improved(),
        pairs: data.pairs,
        observations: data.observations,
        splitDigest,
        alpha: 1,
      }),
    ).toThrow(/alpha must be/);
    expect(() =>
      checkEffectiveness({
        before: seed(),
        after: improved(),
        pairs: data.pairs,
        observations: data.observations,
        splitDigest,
        minMoved: -1,
      }),
    ).toThrow(/minMoved must be/);
  });
});

describe('validateCandidate', () => {
  it('passes at k=1 when the held-out z reaches the alpha-spending threshold', () => {
    const entries = Array.from({ length: 8 }, () => improvedPair());
    const data = pool(entries);
    const record = validateCandidate({
      before: seed(),
      after: improved(),
      pairs: data.pairs,
      observations: data.observations,
      splitDigest: 'confirm',
      k: 1,
    });
    expect(record.passed).toBe(true);
    expect(record.kind).toBe('validate');
    expect(record.split).toBe('CONFIRM');
    expect(record.z).toBeCloseTo(Math.sqrt(8), 10);
    expect(record.zK).toBeCloseTo(1.9599639845, 6);
    expect(record.detail).toContain('passed');
  });

  it('refuses insufficient pairs, no gain, and a z below the threshold, including a stricter k', () => {
    const entries = Array.from({ length: 5 }, () => improvedPair());
    const data = pool(entries);
    const tooFew = validateCandidate({
      before: seed(),
      after: improved(),
      pairs: data.pairs,
      observations: data.observations,
      splitDigest: 'confirm',
      k: 2,
      minPerSelection: 3,
    });
    expect(tooFew.passed).toBe(false);
    expect(tooFew.detail).toContain('insufficient CONFIRM pairs');

    const negative = pool([regressedPair()]);
    const noGain = validateCandidate({
      before: seed(),
      after: improved(),
      pairs: negative.pairs,
      observations: negative.observations,
      splitDigest: 'confirm',
      k: 1,
    });
    expect(noGain.passed).toBe(false);
    expect(noGain.detail).toContain('no positive gain');

    const weak = pool([improvedPair(), improvedPair()]);
    const below = validateCandidate({
      before: seed(),
      after: improved(),
      pairs: weak.pairs,
      observations: weak.observations,
      splitDigest: 'confirm',
      k: 1,
    });
    expect(below.passed).toBe(false);
    expect(below.detail).toContain('threshold not reached');

    const twenty = pool([
      ...Array.from({ length: 5 }, () => improvedPair()),
      ...Array.from({ length: 15 }, () => neutralPair()),
    ]);
    const kOne = validateCandidate({
      before: seed(),
      after: improved(),
      pairs: twenty.pairs.slice(0, 5),
      observations: twenty.observations,
      splitDigest: 'confirm',
      k: 1,
    });
    expect(kOne.passed).toBe(true);
    const kTwo = validateCandidate({
      before: seed(),
      after: improved(),
      pairs: twenty.pairs,
      observations: twenty.observations,
      splitDigest: 'confirm',
      k: 2,
    });
    expect(kTwo.passed).toBe(false);
    expect(kTwo.zK).toBeGreaterThan(kOne.zK);
    expect(kTwo.detail).toContain('threshold not reached');
  });

  it('applies an explicit threshold floor only when it is stricter', () => {
    const entries = Array.from({ length: 8 }, () => improvedPair());
    const data = pool(entries);
    const strict = validateCandidate({
      before: seed(),
      after: improved(),
      pairs: data.pairs,
      observations: data.observations,
      splitDigest: 'confirm',
      k: 1,
      thresholdFloor: 3,
    });
    expect(strict.zK).toBe(3);
    expect(strict.passed).toBe(false);
    const loose = validateCandidate({
      before: seed(),
      after: improved(),
      pairs: data.pairs,
      observations: data.observations,
      splitDigest: 'confirm',
      k: 1,
      thresholdFloor: 0.5,
    });
    expect(loose.zK).toBeCloseTo(1.9599639845, 6);
    expect(loose.passed).toBe(true);
  });

  it('refuses invalid options', () => {
    const base = {
      before: seed(),
      after: improved(),
      pairs: [] as PreferencePair[],
      observations: new Map<string, readonly CandidateObservation[]>(),
      splitDigest: 'confirm',
      k: 1,
    };
    expect(() => validateCandidate({ ...base, k: 0 })).toThrow(/k must be an integer/);
    expect(() => validateCandidate({ ...base, k: 1.5 })).toThrow(/k must be an integer/);
    expect(() => validateCandidate({ ...base, alpha: 0 })).toThrow(/alpha must be/);
    expect(() => validateCandidate({ ...base, minPerSelection: 0 })).toThrow(/minPerSelection/);
    expect(() => validateCandidate({ ...base, thresholdFloor: Number.NaN })).toThrow(/thresholdFloor/);
    expect(() => validateCandidate({ ...base, tieTolerance: -1 })).toThrow(/tieTolerance/);
  });
});
