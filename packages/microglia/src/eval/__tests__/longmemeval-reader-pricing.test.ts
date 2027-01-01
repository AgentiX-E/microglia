import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  LME_READER_PRICING_FIXTURE_REL,
  LME_READER_PRICING_FIXTURE_SCHEMA,
  LME_READER_PRICING_METRIC,
  LME_READER_PRICING_SCHEMA,
  buildReaderPricingRecord,
  checkReaderPricingRecord,
  deriveReaderPricingFixture,
  readerPricingLines,
  readerPricingVerdict,
  readerRatesOf,
  validateReaderPricingFixture,
  type ReaderCandidate,
  type ReaderPricingFixture,
  type ReaderPricingRecord,
  type ReaderPricingRow,
} from '../longmemeval-reader-pricing.js';
import { MEMORY_LANE_DISPATCH_SCHEMA } from '../memory-lane-dispatch.js';
import { repoRoot } from '../bin/lib.js';

const SOURCE = {
  path: LME_READER_PRICING_FIXTURE_REL,
  sha256: createHash('sha256')
    .update(readFileSync(repoRoot(LME_READER_PRICING_FIXTURE_REL), 'utf8'))
    .digest('hex'),
};
const PROVENANCE = {
  treatmentPath: 'eval/results/treatment.json',
  treatmentSha256: 'c'.repeat(64),
  replicatePath: 'eval/results/replicate.json',
  replicateSha256: 'd'.repeat(64),
};

function realFixtureText(): string {
  return readFileSync(repoRoot(LME_READER_PRICING_FIXTURE_REL), 'utf8');
}

function realFixture(): ReaderPricingFixture {
  return validateReaderPricingFixture(JSON.parse(realFixtureText()) as unknown);
}

function rowOf(over: Partial<ReaderPricingRow> = {}): ReaderPricingRow {
  return {
    id: 't1',
    promptTokens: 1000,
    cachedTokens: 400,
    completionTokens: 100,
    judgePromptTokens: 100,
    judgeCachedTokens: 0,
    judgeCompletionTokens: 1,
    ...over,
  };
}

function fixtureOf(rows: readonly ReaderPricingRow[] = [rowOf(), rowOf({ id: 't2' })]): ReaderPricingFixture {
  return {
    schema: LME_READER_PRICING_FIXTURE_SCHEMA,
    dataset: { name: 'synthetic', tasks: rows.length, releaseSha256: 'e'.repeat(64) },
    provenance: PROVENANCE,
    replicatePromptMatches: rows.length,
    rows,
  };
}

function itemOf(index: number, over: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id: `t${index}`,
    promptSha256: 'p'.repeat(64),
    answer: {
      reply: 'x',
      usage: { promptTokens: 10_000, cachedTokens: 6_000, completionTokens: 300, band: 'off_peak', calls: 1 },
    },
    judge: { reply: 'yes', usage: { promptTokens: 100, cachedTokens: 0, completionTokens: 1 } },
    ...over,
  };
}

function treatmentOf(): Record<string, unknown> {
  return {
    schema: MEMORY_LANE_DISPATCH_SCHEMA,
    lane: 'longmemeval-s',
    arm: 'cortex-notes-window-stem-time-budget48k',
    totals: { tasks: 500, correct: 440 },
    items: Array.from({ length: 500 }, (_, index) => itemOf(index)),
  };
}

function replicateOf(): Record<string, unknown> {
  return {
    items: Array.from({ length: 500 }, (_, index) => ({ id: `t${index}`, promptSha256: 'p'.repeat(64) })),
  };
}

describe('validateReaderPricingFixture', () => {
  it('accepts the committed R516 fixture and counts 500 rows', () => {
    const fixture = realFixture();
    expect(fixture.rows).toHaveLength(500);
    expect(fixture.dataset.tasks).toBe(500);
    expect(fixture.replicatePromptMatches).toBe(500);
    expect(fixture.rows[0]!.promptTokens).toBeGreaterThan(0);
  });

  it('rejects every malformed fixture shape with a named reason', () => {
    const base = fixtureOf();
    const cases: readonly [string, (value: Record<string, unknown>) => void, string][] = [
      ['schema', (value) => (value['schema'] = 'other/1'), `fixture schema must be ${LME_READER_PRICING_FIXTURE_SCHEMA}`],
      ['dataset', (value) => (value['dataset'] = null), 'fixture.dataset must be an object'],
      ['provenance', (value) => (value['provenance'] = null), 'fixture.provenance must be an object'],
      [
        'matches',
        (value) => (value['replicatePromptMatches'] = -1),
        'fixture.replicatePromptMatches must be an integer of at least 0',
      ],
      ['rows type', (value) => (value['rows'] = null), 'fixture.rows must be a non-empty array'],
      ['rows empty', (value) => (value['rows'] = []), 'fixture.rows must be a non-empty array'],
      ['row type', (value) => (value['rows'] = [null]), 'fixture.rows[0] must be an object'],
      ['row id', (value) => ((value['rows'] as Record<string, unknown>[])[0]!['id'] = ''), 'fixture.rows[0].id must be a non-empty string'],
      [
        'duplicate',
        (value) => {
          const rows = value['rows'] as Record<string, unknown>[];
          rows[1] = { ...rows[0]! };
        },
        'fixture.rows[1].id duplicates task t1',
      ],
      [
        'prompt',
        (value) => ((value['rows'] as Record<string, unknown>[])[0]!['promptTokens'] = 0),
        'fixture.rows[0].promptTokens must be an integer of at least 1',
      ],
      [
        'cache',
        (value) => ((value['rows'] as Record<string, unknown>[])[0]!['cachedTokens'] = 1001),
        'fixture.rows[0].cachedTokens cannot exceed promptTokens',
      ],
      [
        'completion',
        (value) => ((value['rows'] as Record<string, unknown>[])[0]!['completionTokens'] = -1),
        'fixture.rows[0].completionTokens must be an integer of at least 0',
      ],
      [
        'judge prompt',
        (value) => ((value['rows'] as Record<string, unknown>[])[0]!['judgePromptTokens'] = -1),
        'fixture.rows[0].judgePromptTokens must be an integer of at least 0',
      ],
      [
        'judge cache',
        (value) => ((value['rows'] as Record<string, unknown>[])[0]!['judgeCachedTokens'] = -1),
        'fixture.rows[0].judgeCachedTokens must be an integer of at least 0',
      ],
      [
        'judge completion',
        (value) => ((value['rows'] as Record<string, unknown>[])[0]!['judgeCompletionTokens'] = -1),
        'fixture.rows[0].judgeCompletionTokens must be an integer of at least 0',
      ],
      [
        'dataset tasks',
        (value) => ((value['dataset'] as Record<string, unknown>)['tasks'] = 3),
        'fixture.dataset.tasks 3 does not match 2 rows',
      ],
      [
        'matches too large',
        (value) => (value['replicatePromptMatches'] = 3),
        'fixture.replicatePromptMatches cannot exceed tasks',
      ],
    ];
    for (const [label, mutate, message] of cases) {
      const copy = JSON.parse(JSON.stringify(base)) as Record<string, unknown>;
      mutate(copy);
      expect(() => validateReaderPricingFixture(copy), label).toThrow(message);
    }
  });
});

describe('deriveReaderPricingFixture', () => {
  it('derives one row per task with the token flow and counts prompt matches', () => {
    const fixture = deriveReaderPricingFixture(treatmentOf(), replicateOf(), PROVENANCE);
    expect(fixture.rows).toHaveLength(500);
    expect(fixture.replicatePromptMatches).toBe(500);
    expect(fixture.dataset.tasks).toBe(500);
    expect(fixture.rows[0]).toEqual({
      id: 't0',
      promptTokens: 10_000,
      cachedTokens: 6_000,
      completionTokens: 300,
      judgePromptTokens: 100,
      judgeCachedTokens: 0,
      judgeCompletionTokens: 1,
    });
  });

  it('tolerates a missing judge, a judge without usage, and a missing prompt hash', () => {
    const treatment = treatmentOf();
    const items = treatment['items'] as Record<string, unknown>[];
    items[0]!['judge'] = null;
    items[1]!['judge'] = { reply: 'yes' };
    delete items[2]!['promptSha256'];
    const fixture = deriveReaderPricingFixture(treatment, replicateOf(), PROVENANCE);
    expect(fixture.rows[0]!.judgePromptTokens).toBe(0);
    expect(fixture.rows[1]!.judgePromptTokens).toBe(0);
    expect(fixture.replicatePromptMatches).toBe(499);
  });

  it('rejects every malformed treatment or replicate shape', () => {
    const cases: readonly [string, (fix: () => { treatment: unknown; replicate: unknown }) => void, string][] = [
      ['schema', ({ treatment }) => ((treatment as Record<string, unknown>)['schema'] = 'x'), 'treatment record is not a microglia.memory-lane-dispatch/1 record'],
      ['lane', ({ treatment }) => ((treatment as Record<string, unknown>)['lane'] = 'other'), 'treatment record is not the longmemeval-s lane'],
      ['arm', ({ treatment }) => ((treatment as Record<string, unknown>)['arm'] = ''), 'treatment record.arm must be a non-empty string'],
      ['totals', ({ treatment }) => ((treatment as Record<string, unknown>)['totals'] = null), 'treatment record.totals must be an object'],
      [
        'tasks type',
        ({ treatment }) => (((treatment as Record<string, unknown>)['totals'] as Record<string, unknown>)['tasks'] = '500'),
        'treatment record.totals.tasks must be an integer of at least 1',
      ],
      [
        'correct range',
        ({ treatment }) => (((treatment as Record<string, unknown>)['totals'] as Record<string, unknown>)['correct'] = 501),
        'treatment record.totals.correct cannot exceed tasks',
      ],
      [
        'tasks count',
        ({ treatment }) => {
          const totals = (treatment as Record<string, unknown>)['totals'] as Record<string, unknown>;
          totals['tasks'] = 4;
          totals['correct'] = 4;
        },
        'treatment record is not the registered 500-task split',
      ],
      [
        'correct value',
        ({ treatment }) => (((treatment as Record<string, unknown>)['totals'] as Record<string, unknown>)['correct'] = 439),
        'treatment record is not the registered 440/500 claimed arm',
      ],
      ['items type', ({ treatment }) => ((treatment as Record<string, unknown>)['items'] = null), 'treatment record.items must be a non-empty array'],
      ['items count', ({ treatment }) => (((treatment as Record<string, unknown>)['items'] as unknown[]).pop()), 'treatment record must carry one item per task'],
      [
        'item type',
        ({ treatment }) => (((treatment as Record<string, unknown>)['items'] as unknown[])[0] = null),
        'treatment record.items[0] must be an object',
      ],
      [
        'item id',
        ({ treatment }) => ((((treatment as Record<string, unknown>)['items'] as Record<string, unknown>[])[0]!)['id'] = ''),
        'treatment record.items[0].id must be a non-empty string',
      ],
      [
        'duplicate item',
        ({ treatment }) => {
          const items = (treatment as Record<string, unknown>)['items'] as Record<string, unknown>[];
          items[1] = { ...items[0]! };
        },
        'treatment record duplicates task t0',
      ],
      [
        'answer',
        ({ treatment }) => ((((treatment as Record<string, unknown>)['items'] as Record<string, unknown>[])[0]!)['answer'] = null),
        'treatment record.items[0].answer must be an object',
      ],
      [
        'usage',
        ({ treatment }) => {
          const item = ((treatment as Record<string, unknown>)['items'] as Record<string, unknown>[])[0]!;
          (item['answer'] as Record<string, unknown>)['usage'] = null;
        },
        'treatment record.items[0].answer.usage must be an object',
      ],
      [
        'usage cache',
        ({ treatment }) => {
          const item = ((treatment as Record<string, unknown>)['items'] as Record<string, unknown>[])[0]!;
          ((item['answer'] as Record<string, unknown>)['usage'] as Record<string, unknown>)['cachedTokens'] = 99_999;
        },
        'treatment record.items[0].answer.usage.cachedTokens cannot exceed promptTokens',
      ],
      [
        'judge type',
        ({ treatment }) => ((((treatment as Record<string, unknown>)['items'] as Record<string, unknown>[])[0]!)['judge'] = 7),
        'treatment record.items[0].judge must be an object',
      ],
      [
        'judge usage',
        ({ treatment }) => {
          const item = ((treatment as Record<string, unknown>)['items'] as Record<string, unknown>[])[0]!;
          item['judge'] = { usage: { promptTokens: 0, cachedTokens: 0, completionTokens: 0 } };
        },
        'treatment record.items[0].judge.usage.promptTokens must be an integer of at least 1',
      ],
      ['replicate items', ({ replicate }) => ((replicate as Record<string, unknown>)['items'] = null), 'replicate record.items must be a non-empty array'],
      ['replicate count', ({ replicate }) => (((replicate as Record<string, unknown>)['items'] as unknown[]).pop()), 'replicate record must carry one item per task'],
      [
        'replicate type',
        ({ replicate }) => (((replicate as Record<string, unknown>)['items'] as unknown[])[0] = null),
        'replicate record.items[0] must be an object',
      ],
      [
        'replicate id',
        ({ replicate }) => ((((replicate as Record<string, unknown>)['items'] as Record<string, unknown>[])[0]!)['id'] = ''),
        'replicate record item.id must be a non-empty string',
      ],
      [
        'replicate duplicate',
        ({ replicate }) => {
          const items = (replicate as Record<string, unknown>)['items'] as Record<string, unknown>[];
          items[1] = { ...items[0]! };
        },
        'replicate record duplicates task t0',
      ],
      [
        'replicate missing',
        ({ replicate }) => (((replicate as Record<string, unknown>)['items'] as Record<string, unknown>[])[0]!)['id'] = 'zz',
        'replicate record has no item for task t0',
      ],
    ];
    expect(() => deriveReaderPricingFixture(null, replicateOf(), PROVENANCE)).toThrow(
      'treatment record must be an object',
    );
    for (const [label, mutate, message] of cases) {
      const subject = { treatment: treatmentOf(), replicate: replicateOf() };
      mutate(subject);
      expect(() => deriveReaderPricingFixture(subject.treatment, subject.replicate, PROVENANCE), label).toThrow(message);
    }
  });
});

describe('buildReaderPricingRecord on the committed R516 fixture', () => {
  const fixture = realFixture();
  const record = buildReaderPricingRecord(fixture, SOURCE);

  it('reproduces the recorded 48k bill from tokens and prices three candidates', () => {
    expect(record.schema).toBe(LME_READER_PRICING_SCHEMA);
    expect(record.metric).toBe(LME_READER_PRICING_METRIC);
    expect(record.baseline.answerCalls).toBe(500);
    expect(record.baseline.judgeCalls).toBe(499);
    expect(record.baseline.promptTokens).toBe(5_293_185);
    expect(record.baseline.cachedTokens).toBe(3_438_848);
    expect(record.baseline.completionTokens).toBe(187_804);
    expect(record.baseline.answerCny).toBe(2.8883);
    expect(record.baseline.judgeCny).toBe(0.1072);
    expect(record.baseline.totalCny).toBe(2.9955);
    expect(record.verdict.recordedBaselineCny).toBe(2.9952);
    expect(record.verdict.recordDeltaCny).toBe(0.0003);
    expect(record.verdict.baselineReproduces).toBe(true);
    expect(record.rates.flash.miss).toBe(0.15);
    expect(record.rates.pro.miss).toBe(0.66);
    expect(record.rates.cnyPerUsd).toBe(7.2);
  });

  it('prices the three candidates at the committed off-peak rows', () => {
    const [swap, plan, reread] = record.candidates;
    expect(swap).toMatchObject({
      id: 'stronger-reader',
      model: 'deepseek-v4-pro',
      answerCalls: 500,
      judgeCalls: 499,
      promptTokens: 5_293_185,
      cachedTokens: 3_438_848,
      completionTokens: 187_804,
      totalCny: 12.1411,
      multiplier: 4.0531,
      deltaCny: 9.1456,
      noCacheTotalCny: 27.9377,
      fitsCeiling: false,
      mechanismRefuted: false,
      targets: 19,
      gateTasks: 448,
      gateAccuracy: 0.896,
      ceilingTasks: 459,
      ceilingAccuracy: 0.918,
    });
    expect(plan).toMatchObject({
      id: 'decompose-then-answer',
      model: 'deepseek-flash',
      answerCalls: 1000,
      promptTokens: 5_545_185,
      cachedTokens: 3_438_848,
      completionTokens: 448_000,
      totalCny: 4.3917,
      multiplier: 1.4661,
      deltaCny: 1.3962,
      noCacheTotalCny: 8.0314,
      fitsCeiling: true,
      mechanismRefuted: false,
    });
    expect(reread).toMatchObject({
      id: 'second-read',
      model: 'deepseek-flash',
      answerCalls: 1000,
      promptTokens: 10_586_370,
      cachedTokens: 6_877_696,
      completionTokens: 443_804,
      totalCny: 6.1784,
      multiplier: 2.0626,
      deltaCny: 3.1829,
      noCacheTotalCny: 13.4577,
      fitsCeiling: false,
      mechanismRefuted: true,
    });
  });

  it('recommends the one affordable unrefuted candidate and never authorises a dispatch', () => {
    expect(record.verdict).toMatchObject({
      armCeilingCny: 6,
      recoveryGate: 8,
      gatePp: 1.6,
      comprehensionMisses: 19,
      comprehensionPp: 3.8,
      baselineCny: 2.9955,
      affordableIds: ['decompose-then-answer'],
      recommended: 'decompose-then-answer',
      recommendedTotalCny: 4.3917,
      recommendedDeltaCny: 1.3962,
      headroomCny: 1.6083,
      deltaPerPpCny: 0.872625,
      gateTasks: 448,
      gateAccuracy: 0.896,
      ceilingTasks: 459,
      ceilingAccuracy: 0.918,
      outcome: 'proceed',
      dispatchRecommended: false,
    });
    expect(record.verdict.reason).toContain('cheapest of 1 affordable unrefuted candidate');
    expect(record.cost).toEqual({ calls: 0, cny: 0 });
    expect(record.limitations).toHaveLength(7);
    expect(record.replicatePromptMatches).toBe(500);
  });

  it('replays the committed record byte for byte and prints its reading', () => {
    const storedText = readFileSync(repoRoot('eval/results/poc-longmemeval-reader-pricing-r516.json'), 'utf8');
    const stored = JSON.parse(storedText) as ReaderPricingRecord;
    expect(() => checkReaderPricingRecord(stored, fixture, SOURCE)).not.toThrow();
    expect(JSON.stringify(record)).toBe(JSON.stringify(stored));
    const lines = readerPricingLines(record);
    expect(lines[0]).toBe('metric: longmemeval-reader-pricing@zero-call/1');
    expect(lines[1]).toContain('baseline: 500 answer calls + 499 judge calls, CNY 2.9955');
    expect(lines[2]).toContain('candidate stronger-reader: deepseek-v4-pro');
    expect(lines[2]).toContain('fits false, refuted false');
    expect(lines[3]).toContain('candidate decompose-then-answer: deepseek-flash');
    expect(lines[3]).toContain('CNY 4.3917 (1.47x, +1.3962)');
    expect(lines[4]).toContain('candidate second-read: deepseek-flash');
    expect(lines[4]).toContain('refuted true');
    expect(lines[5]).toContain('outcome proceed, recommended decompose-then-answer');
    expect(lines[5]).toContain('dispatch false');
    expect(lines[6]).toBe('cost: CNY 0, 0 calls');
  });

  it('prints none when a record carries no recommendation', () => {
    const retired = {
      ...record,
      verdict: readerPricingVerdict(record.baseline, [
        { ...record.candidates[0]!, id: 'stronger-reader', fitsCeiling: false },
      ]),
    };
    const lines = readerPricingLines(retired);
    expect(lines[5]).toContain('outcome retire, recommended none');
  });
});

describe('readerPricingVerdict', () => {
  const baseline = {
    answerCalls: 500,
    judgeCalls: 499,
    promptTokens: 1,
    cachedTokens: 0,
    completionTokens: 0,
    answerCny: 2.8883,
    judgeCny: 0.1072,
    totalCny: 2.9955,
  };
  function candidate(over: Partial<ReaderCandidate>): ReaderCandidate {
    return {
      id: 'decompose-then-answer',
      model: 'deepseek-flash',
      answerCalls: 1000,
      judgeCalls: 499,
      promptTokens: 1,
      cachedTokens: 0,
      completionTokens: 0,
      answerCny: 1,
      judgeCny: 0.1072,
      totalCny: 5,
      multiplier: 1.5,
      deltaCny: 2,
      noCacheTotalCny: 6,
      fitsCeiling: true,
      mechanismRefuted: false,
      targets: 19,
      gateTasks: 448,
      gateAccuracy: 0.896,
      ceilingTasks: 459,
      ceilingAccuracy: 0.918,
      ...over,
    };
  }

  it('retires when no affordable unrefuted candidate exists', () => {
    const verdict = readerPricingVerdict(baseline, [
      candidate({ id: 'stronger-reader', totalCny: 12, fitsCeiling: false }),
      candidate({ id: 'second-read', totalCny: 5.5, mechanismRefuted: true }),
    ]);
    expect(verdict.outcome).toBe('retire');
    expect(verdict.recommended).toBe('');
    expect(verdict.recommendedTotalCny).toBe(0);
    expect(verdict.headroomCny).toBe(0);
    expect(verdict.deltaPerPpCny).toBe(0);
    expect(verdict.reason).toBe('no unrefuted candidate fits CNY 6; affordable 1 of 2');
    expect(verdict.affordableIds).toEqual(['second-read']);
  });

  it('picks the cheapest of several affordable candidates and pluralises the reason', () => {
    const verdict = readerPricingVerdict(baseline, [
      candidate({ id: 'stronger-reader', totalCny: 5.4, deltaCny: 2.4 }),
      candidate({ id: 'decompose-then-answer', totalCny: 4.4, deltaCny: 1.4 }),
    ]);
    expect(verdict.recommended).toBe('decompose-then-answer');
    expect(verdict.recommendedTotalCny).toBe(4.4);
    expect(verdict.headroomCny).toBe(1.6);
    expect(verdict.deltaPerPpCny).toBe(0.875);
    expect(verdict.reason).toContain('cheapest of 2 affordable unrefuted candidates');
  });

  it('breaks an equal-total tie by candidate id', () => {
    const verdict = readerPricingVerdict(baseline, [
      candidate({ id: 'stronger-reader', totalCny: 4.4, deltaCny: 1.4 }),
      candidate({ id: 'decompose-then-answer', totalCny: 4.4, deltaCny: 1.4 }),
    ]);
    expect(verdict.recommended).toBe('decompose-then-answer');
  });
});

describe('buildReaderPricingRecord refusals and checkReaderPricingRecord', () => {
  it('refuses a token flow that does not reproduce the recorded bill', () => {
    const fixture = fixtureOf();
    expect(() => buildReaderPricingRecord(fixture, SOURCE)).toThrow(
      /does not reproduce the recorded CNY 2\.9952/,
    );
  });

  it('refuses a drifted record, a foreign schema and a foreign source hash', () => {
    const fixture = realFixture();
    const record = buildReaderPricingRecord(fixture, SOURCE);
    const drifted = JSON.parse(JSON.stringify(record)) as ReaderPricingRecord;
    (drifted as { candidates: Record<string, unknown>[] }).candidates[1]!['totalCny'] = 1;
    expect(() => checkReaderPricingRecord(drifted, fixture, SOURCE)).toThrow('record drifted from inputs');
    expect(() =>
      checkReaderPricingRecord({ ...record, schema: 'other/1' }, fixture, SOURCE),
    ).toThrow('schema mismatch');
    expect(() =>
      checkReaderPricingRecord(record, fixture, { ...SOURCE, sha256: 'f'.repeat(64) }),
    ).toThrow('source sha256 mismatch');
  });

  it('looks up off-peak rows and refuses models the card does not price', () => {
    expect(readerRatesOf('deepseek-flash').out).toBe(0.6);
    expect(readerRatesOf('deepseek-v4-pro').hit).toBe(0.022);
    expect(() => readerRatesOf('mystery-model')).toThrow('the rate card does not price mystery-model');
  });
});
