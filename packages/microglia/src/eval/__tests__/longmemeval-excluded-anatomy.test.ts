import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  LME_EXCLUDED_BY_REASON,
  LME_EXCLUDED_FIXTURE_REL,
  LME_EXCLUDED_FIXTURE_SCHEMA,
  LME_EXCLUDED_METRIC,
  LME_EXCLUDED_SCHEMA,
  LME_EXCLUDED_SHAPES,
  LME_EXCLUDED_TARGETS,
  LME_EXCLUDED_TASKS,
  buildExcludedAnatomyRecord,
  checkExcludedAnatomyRecord,
  deriveExcludedFixture,
  excludedAnatomyLines,
  excludedOutcomeOf,
  excludedReasonOf,
  replyShapeOf,
  validateExcludedFixture,
  type ExcludedFixture,
  type ExcludedVerdicts,
} from '../longmemeval-excluded-anatomy.js';

const sha256 = (text: string): string => createHash('sha256').update(text, 'utf8').digest('hex');

type LocusTask = { readonly id: string; readonly type: string; readonly abstention: boolean; readonly tokens: unknown[] };

function validFixture(): ExcludedFixture {
  const rows = Array.from({ length: 19 }, (_, n) => {
    const reason = n < 10 ? 'tokenless' : n < 16 ? 'abstention' : 'preference';
    return {
      id: `e${String(n).padStart(3, '0')}`,
      reason,
      type: reason === 'preference' ? 'single-session-preference' : 'multi-session',
      taskClass: 'unscored',
      packChars: 45_000 + n * 100,
      replyChars: 100 + n,
      completionTokens: 100 + n * 10,
      cachedTokens: 6000,
      promptTokens: 10_000,
      judgeVerdict: 'no',
      deterministicCorrect: n < 2,
      reply: n === 0 ? "I don't have enough information from the notes to answer." : `You have ${String(n)} items: alpha and beta.`,
    };
  });
  return {
    schema: LME_EXCLUDED_FIXTURE_SCHEMA,
    dataset: { name: 'LongMemEval-S', tasks: LME_EXCLUDED_TASKS, releaseSha256: 'a'.repeat(64) },
    provenance: {
      releaseSha256: 'a'.repeat(64),
      treatmentSha256: 'b'.repeat(64),
      locusSha256: 'c'.repeat(64),
      ledgerSha256: 'd'.repeat(64),
      r507Sha256: 'e'.repeat(64),
    },
    population: { tasks: 500, correct: 440, misses: 60, excluded: 19 },
    r507: { bestSignal: 'coverage', bestNet: -1, cleared: false, signals: 5 },
    rows,
  };
}

function syntheticSources(): {
  treatment: unknown;
  locus: unknown;
  ledger: unknown;
  r507: unknown;
} {
  const fixture = validFixture();
  const items = fixture.rows.map((row) => ({
    id: row.id,
    answer: {
      reply: row.reply,
      usage: {
        completionTokens: row.completionTokens,
        cachedTokens: row.cachedTokens,
        promptTokens: row.promptTokens,
      },
    },
    judge: { reply: row.judgeVerdict },
    deterministicCorrect: row.deterministicCorrect,
  }));
  const tasks: LocusTask[] = Array.from({ length: 500 }, (_, n) => {
    if (n < 19) {
      const row = fixture.rows[n]!;
      return {
        id: row.id,
        type: row.type,
        abstention: row.reason === 'abstention',
        tokens: row.reason === 'tokenless' ? [] : [{ hash: 'x' }],
      };
    }
    const prefix = n < 60 ? 'm' : 'c';
    return { id: `${prefix}${String(n).padStart(3, '0')}`, type: 'multi-session', abstention: false, tokens: [{ hash: 'x' }] };
  });
  const rows = Array.from({ length: 500 }, (_, n) => {
    if (n < 19) {
      const row = fixture.rows[n]!;
      return { id: row.id, treatment: { correct: false, taskClass: 'unscored', chars: row.packChars } };
    }
    if (n < 60) {
      return { id: `m${String(n).padStart(3, '0')}`, treatment: { correct: false, taskClass: 'truncated', chars: 12_000 } };
    }
    return { id: `c${String(n).padStart(3, '0')}`, treatment: { correct: true, taskClass: 'full', chars: 12_000 } };
  });
  return {
    treatment: { items },
    locus: { tasks },
    ledger: { rows },
    r507: { signals: [1, 2, 3, 4, 5], verdict: { bestSignal: 'coverage', bestNet: -1, cleared: false } },
  };
}

describe('R520 excluded-anatomy classification', () => {
  it('applies the registered reason precedence', () => {
    expect(excludedReasonOf({ id: 'a', type: 'single-session-preference', abstention: true, tokens: [] } as LocusTask)).toBe('abstention');
    expect(excludedReasonOf({ id: 'b', type: 'single-session-preference', abstention: false, tokens: [] } as LocusTask)).toBe('preference');
    expect(excludedReasonOf({ id: 'c', type: 'multi-session', abstention: false, tokens: [] } as LocusTask)).toBe('tokenless');
    expect(excludedReasonOf({ id: 'd', type: 'multi-session', abstention: false, tokens: [{ hash: 'x' }] } as LocusTask)).toBe('answerable');
  });

  it('classifies deterministic reply shapes in registered precedence', () => {
    expect(replyShapeOf("I don't have enough information to answer.")).toBe('refusal');
    expect(replyShapeOf('Perhaps around 4 years, if that is what you meant.')).toBe('hedged');
    expect(replyShapeOf('You have 3 items:\n\n1. Alpha\n2. Beta')).toBe('enumeration');
    expect(replyShapeOf('7 days.')).toBe('numeric');
    expect(replyShapeOf('Harvard University.')).toBe('entity');
    expect(replyShapeOf('You bought two plants in the last month: a peace lily and a succulent, which you bought from a nursery about two weeks before May 20.')).toBe('other');
  });

  it('commits the registered constants', () => {
    expect(LME_EXCLUDED_TASKS).toBe(500);
    expect(LME_EXCLUDED_TARGETS).toBe(19);
    expect(LME_EXCLUDED_BY_REASON).toEqual({ abstention: 6, preference: 3, tokenless: 10 });
    expect(LME_EXCLUDED_SHAPES).toEqual(['refusal', 'hedged', 'enumeration', 'numeric', 'entity', 'other']);
    expect(LME_EXCLUDED_FIXTURE_REL).toBe('eval/fixtures/longmemeval-excluded-anatomy-r520.json');
    expect(LME_EXCLUDED_SCHEMA).toBe('microglia.longmemeval-excluded-anatomy/1');
    expect(LME_EXCLUDED_METRIC).toBe('longmemeval-excluded-anatomy@reply-shape-and-ceiling@zero-call/1');
  });
});

describe('R520 excluded-anatomy derivation', () => {
  it('derives the 19 excluded rows from committed sources', () => {
    const s = syntheticSources();
    const fixture = deriveExcludedFixture(s.treatment, s.locus, s.ledger, s.r507, {
      releaseSha256: 'a'.repeat(64),
      treatmentSha256: 'b'.repeat(64),
      locusSha256: 'c'.repeat(64),
      ledgerSha256: 'd'.repeat(64),
      r507Sha256: 'e'.repeat(64),
    });
    expect(fixture.rows).toHaveLength(19);
    expect(fixture.population).toEqual({ tasks: 500, correct: 440, misses: 60, excluded: 19 });
    expect(fixture.r507).toEqual({ bestSignal: 'coverage', bestNet: -1, cleared: false, signals: 5 });
  });

  it('rejects a treatment record without items', () => {
    const s = syntheticSources();
    expect(() => deriveExcludedFixture({ items: 'bad' }, s.locus, s.ledger, s.r507, validFixture().provenance)).toThrow(RangeError);
  });

  it('rejects a treatment item without an answer object', () => {
    const s = syntheticSources();
    expect(() => deriveExcludedFixture({ items: [{ id: 'e000' }] }, s.locus, s.ledger, s.r507, validFixture().provenance)).toThrow(RangeError);
  });

  it('rejects a locus fixture without tasks', () => {
    const s = syntheticSources();
    expect(() => deriveExcludedFixture(s.treatment, { tasks: 'bad' }, s.ledger, s.r507, validFixture().provenance)).toThrow(RangeError);
  });

  it('rejects a ledger fixture without rows', () => {
    const s = syntheticSources();
    expect(() => deriveExcludedFixture(s.treatment, s.locus, { rows: 'bad' }, s.r507, validFixture().provenance)).toThrow(RangeError);
  });

  it('rejects an R507 record without signals', () => {
    const s = syntheticSources();
    expect(() => deriveExcludedFixture(s.treatment, s.locus, s.ledger, { signals: 'bad' }, validFixture().provenance)).toThrow(RangeError);
  });

  it('rejects a treatment item whose id is not in the ledger', () => {
    const s = syntheticSources();
    expect(() => deriveExcludedFixture(s.treatment, s.locus, { rows: [] }, s.r507, validFixture().provenance)).toThrow(RangeError);
  });

  it('rejects a ledger row whose treatment is not an object', () => {
    const s = syntheticSources();
    expect(() => deriveExcludedFixture(s.treatment, s.locus, { rows: [{ id: 'e000' }] }, s.r507, validFixture().provenance)).toThrow(RangeError);
  });

  it('rejects a non-integer R507 bestNet', () => {
    const s = syntheticSources();
    const r507 = s.r507 as { verdict: Record<string, unknown> };
    expect(() => deriveExcludedFixture(s.treatment, s.locus, s.ledger, { ...s.r507, verdict: { ...r507.verdict, bestNet: -1.5 } }, validFixture().provenance)).toThrow(RangeError);
  });

  it('rejects a locus task whose tokens are not an array', () => {
    const s = syntheticSources();
    const locus = s.locus as { tasks: Record<string, unknown>[] };
    const tasks = locus.tasks.map((task, index) => (index === 0 ? { ...task, tokens: 'bad' } : task));
    expect(() => deriveExcludedFixture(s.treatment, { tasks }, s.ledger, s.r507, validFixture().provenance)).toThrow(RangeError);
  });

  it('rejects a ledger row whose id is missing from the locus fixture', () => {
    const s = syntheticSources();
    const ledger = s.ledger as { rows: Record<string, unknown>[] };
    const rows = ledger.rows.map((row, index) => (index === 0 ? { ...row, id: 'orphan' } : row));
    expect(() => deriveExcludedFixture(s.treatment, s.locus, { rows }, s.r507, validFixture().provenance)).toThrow(RangeError);
  });

  it('rejects a ledger that does not describe 500 tasks', () => {
    const s = syntheticSources();
    const ledger = s.ledger as { rows: unknown[] };
    expect(() => deriveExcludedFixture(s.treatment, s.locus, { rows: ledger.rows.slice(0, 499) }, s.r507, validFixture().provenance)).toThrow(RangeError);
  });

  it('rejects an excluded row missing from the treatment record', () => {
    const s = syntheticSources();
    expect(() => deriveExcludedFixture({ items: [] }, s.locus, s.ledger, s.r507, validFixture().provenance)).toThrow(RangeError);
  });
});

describe('R520 excluded-anatomy fixture validation', () => {
  it('accepts the valid fixture', () => {
    expect(validateExcludedFixture(validFixture()).rows).toHaveLength(19);
  });

  it.each([
    ['non-object', null],
    ['schema', { ...validFixture(), schema: 'bad' }],
    ['dataset', { ...validFixture(), dataset: 1 }],
    ['dataset tasks', { ...validFixture(), dataset: { ...validFixture().dataset, tasks: 1 } }],
    ['provenance', { ...validFixture(), provenance: 1 }],
    ['population', { ...validFixture(), population: 1 }],
    ['r507', { ...validFixture(), r507: 1 }],
    ['rows', { ...validFixture(), rows: [] }],
  ])('rejects %s', (_label, candidate) => {
    expect(() => validateExcludedFixture(candidate)).toThrow(RangeError);
  });

  it.each(['id', 'reason', 'type', 'taskClass', 'packChars', 'replyChars', 'completionTokens', 'cachedTokens', 'promptTokens', 'judgeVerdict', 'deterministicCorrect', 'reply'] as const)(
    'rejects a bad row field %s',
    (field) => {
      const fixture = validFixture();
      const bad = field === 'deterministicCorrect' ? 'yes' : field === 'judgeVerdict' ? 1 : field.includes('Chars') || field.includes('Tokens') ? -1 : '';
      const rows = fixture.rows.map((row, i) => (i === 0 ? { ...row, [field]: bad } : row));
      expect(() => validateExcludedFixture({ ...fixture, rows })).toThrow(RangeError);
    },
  );

  it('rejects an unknown reason', () => {
    const fixture = validFixture();
    const rows = fixture.rows.map((row, i) => (i === 0 ? { ...row, reason: 'other' } : row));
    expect(() => validateExcludedFixture({ ...fixture, rows })).toThrow(RangeError);
  });

  it('rejects a wrong reason census', () => {
    const fixture = validFixture();
    const rows = fixture.rows.map((row, i) => (i === 0 ? { ...row, reason: 'preference' } : row));
    expect(() => validateExcludedFixture({ ...fixture, rows })).toThrow(RangeError);
  });

  it('rejects repeated ids', () => {
    const fixture = validFixture();
    const rows = fixture.rows.map((row, i) => (i === 0 ? { ...row, id: fixture.rows[1]!.id } : row));
    expect(() => validateExcludedFixture({ ...fixture, rows })).toThrow(RangeError);
  });
});

describe('R520 excluded-anatomy record', () => {
  it('builds a replayable record with the registered ceiling and verdicts', () => {
    const fixture = validFixture();
    const record = buildExcludedAnatomyRecord(fixture);
    expect(record.metric).toBe(LME_EXCLUDED_METRIC);
    expect(record.byReason).toEqual({
      abstention: { count: 6, ceilingPp: 1.2 },
      preference: { count: 3, ceilingPp: 0.6 },
      tokenless: { count: 10, ceilingPp: 2.0 },
    });
    expect(record.ceilingPp).toBe(3.8);
    expect(record.judgeOnlyWrong).toBe(2);
    expect(record.verdicts).toEqual({
      censusComplete: true,
      populationConsistent: true,
      r507Consistent: true,
      noFreeSignalPositive: true,
      fluencyDominates: true,
    });
    expect(record.verdicts.fluencyDominates).toBe(true);
    expect(record.outcome).toBe('retire');
    expect(record.dispatchRecommended).toBe(false);
    expect(record.cost).toEqual({ calls: 0, cny: 0 });
    expect(checkExcludedAnatomyRecord(record, fixture)).toBe(true);
    expect(() => checkExcludedAnatomyRecord({ ...record, ceilingPp: 4 }, fixture)).toThrow(RangeError);
  });

  it('recomputes byte for byte through the derivation path', () => {
    const s = syntheticSources();
    const fixture = deriveExcludedFixture(s.treatment, s.locus, s.ledger, s.r507, validFixture().provenance);
    const record = buildExcludedAnatomyRecord(fixture);
    expect(JSON.stringify(record)).toBe(JSON.stringify(buildExcludedAnatomyRecord(validateExcludedFixture(JSON.parse(JSON.stringify(fixture))))));
  });

  it.each([
    ['censusComplete', { censusComplete: false }],
    ['populationConsistent', { populationConsistent: false }],
    ['r507Consistent', { r507Consistent: false }],
    ['noFreeSignalPositive', { noFreeSignalPositive: false }],
  ])('returns candidate when %s is false', (_label, patch) => {
    const base: ExcludedVerdicts = {
      censusComplete: true,
      populationConsistent: true,
      r507Consistent: true,
      noFreeSignalPositive: true,
      fluencyDominates: true,
    };
    expect(excludedOutcomeOf({ ...base, ...patch })).toBe('candidate');
  });

  it('retires when all four gates are true', () => {
    expect(
      excludedOutcomeOf({
        censusComplete: true,
        populationConsistent: true,
        r507Consistent: true,
        noFreeSignalPositive: true,
        fluencyDominates: true,
      }),
    ).toBe('retire');
  });

  it('prints the registered readout lines', () => {
    const lines = excludedAnatomyLines(buildExcludedAnatomyRecord(validFixture()));
    expect(lines).toHaveLength(6);
    expect(lines[0]).toContain(LME_EXCLUDED_METRIC);
    expect(lines[1]).toContain('excluded 19 / 500 = 3.8 pp');
    expect(lines[2]).toContain('tokenless 10');
    expect(lines[3]).toContain('refusal 1');
    expect(lines[4]).toContain('judge-only wrong 2');
    expect(lines[5]).toContain('retire');
  });
});
