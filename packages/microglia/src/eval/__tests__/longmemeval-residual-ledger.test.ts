import { describe, expect, it } from 'vitest';
import {
  LME_RESIDUAL_LEDGER_FIXTURE_SCHEMA,
  LME_RESIDUAL_LEDGER_METRIC,
  LME_RESIDUAL_LEDGER_SCHEMA,
  RESIDUAL_LEDGER_CANDIDATES,
  RESIDUAL_LEDGER_GATES,
  buildResidualLedgerRecord,
  checkResidualLedgerRecord,
  deriveResidualLedgerFixture,
  residualLedgerLines,
  residualMechanismOf,
  residualReasonOf,
  validateResidualLedgerFixture,
  type ResidualLedgerCell,
  type ResidualLedgerClass,
  type ResidualLedgerFixture,
  type ResidualLedgerReason,
  type ResidualLedgerRecord,
  type ResidualLedgerRow,
} from '../longmemeval-residual-ledger.js';
import { MEMORY_LANE_DISPATCH_SCHEMA } from '../memory-lane-dispatch.js';
import { contentTokens, tokenHash } from '../longmemeval-fact-coverage.js';
import { LME_FACT_LOCUS_SCHEMA, type LmeFactLocusTask } from '../longmemeval-fact-locus.js';

const SOURCE = { path: 'eval/fixtures/longmemeval-residual-ledger.json', sha256: 'f'.repeat(64) };

const DATASET = { name: 'LongMemEval-S', tasks: 1, releaseSha256: 'a'.repeat(64) };

const PROVENANCE = {
  releaseSha256: 'a'.repeat(64),
  locusPath: 'eval/fixtures/longmemeval-fact-locus.json',
  locusSha256: 'b'.repeat(64),
  baselinePath: 'eval/results/poc-memory-lane-full-lme-window-budget32k-r500.json',
  baselineSha256: 'c'.repeat(64),
  treatmentPath: 'eval/results/poc-memory-lane-full-lme-window-budget48k-r500.json',
  treatmentSha256: 'd'.repeat(64),
};

type CellSpec = Partial<ResidualLedgerCell>;

function cell(cls: ResidualLedgerClass, correct: boolean, extras: CellSpec = {}): ResidualLedgerCell {
  return {
    taskClass: cls,
    correct,
    chars: 100,
    verdict: correct ? 'yes' : 'no',
    deterministicCorrect: false,
    ...extras,
  };
}

function row(
  id: string,
  type: string,
  reason: ResidualLedgerReason,
  baseClass: ResidualLedgerClass,
  trtClass: ResidualLedgerClass,
  baseCorrect: boolean,
  trtCorrect: boolean,
  extras: { readonly base?: CellSpec; readonly trt?: CellSpec } = {},
): ResidualLedgerRow {
  return {
    id,
    type,
    reason,
    baseline: cell(baseClass, baseCorrect, extras.base),
    treatment: cell(trtClass, trtCorrect, extras.trt),
  };
}

function fixtureOf(rows: readonly ResidualLedgerRow[], baselineCorrect?: number, treatmentCorrect?: number): ResidualLedgerFixture {
  const tasks = rows.length;
  const base = baselineCorrect ?? rows.filter((entry) => entry.baseline.correct).length;
  const trt = treatmentCorrect ?? rows.filter((entry) => entry.treatment.correct).length;
  const pp = (part: number): number => (tasks === 0 ? 0 : Math.round((100 * part) / tasks * 100) / 100);
  return {
    schema: LME_RESIDUAL_LEDGER_FIXTURE_SCHEMA,
    dataset: { ...DATASET, tasks },
    provenance: PROVENANCE,
    arms: {
      baseline: { arm: 'cortex-notes-window-stem-time-budget32k', record: PROVENANCE.baselinePath, sha256: 'c'.repeat(64), tasks, correct: base, accuracyPp: pp(base) },
      treatment: { arm: 'cortex-notes-window-stem-time-budget48k', record: PROVENANCE.treatmentPath, sha256: 'd'.repeat(64), tasks, correct: trt, accuracyPp: pp(trt) },
    },
    rows,
  };
}

/** Nine misses, three losses (two abstention), two gains over twelve tasks. */
function twelveRows(): ResidualLedgerRow[] {
  return [
    row('m1', 'multi-session', 'answerable', 'full', 'full', false, false, { trt: { deterministicCorrect: false } }),
    row('m2', 'multi-session', 'tokenless', 'unscored', 'unscored', false, false, { trt: { deterministicCorrect: true } }),
    row('m3', 'multi-session', 'answerable', 'truncated', 'truncated', false, false, { trt: { verdict: 'unparsed' } }),
    row('m4', 'temporal-reasoning', 'answerable', 'numeric', 'numeric', false, false),
    row('m5', 'temporal-reasoning', 'abstention', 'unscored', 'unscored', true, false),
    row('m6', 'multi-session', 'abstention', 'unscored', 'unscored', true, false),
    row('m7', 'single-session-user', 'answerable', 'full', 'full', true, false),
    row('m8', 'knowledge-update', 'answerable', 'full', 'full', false, false),
    row('m9', 'multi-session', 'tokenless', 'unscored', 'unscored', false, true),
    row('m10', 'multi-session', 'answerable', 'full', 'full', false, true),
    row('m11', 'single-session-preference', 'preference', 'unscored', 'unscored', false, false),
    row('m12', 'multi-session', 'answerable', 'full', 'full', true, true),
  ];
}

describe('residual reasons and mechanisms', () => {
  const task = (overrides: Partial<LmeFactLocusTask>): LmeFactLocusTask => ({
    id: 'q',
    type: 'multi-session',
    answerSessions: ['s1'],
    abstention: false,
    tokens: [{ hash: 'h', numeric: false, sessions: ['s1'] }],
    ...overrides,
  });

  it('classifies the reason in the registered precedence', () => {
    expect(residualReasonOf(task({ abstention: true }))).toBe('abstention');
    expect(residualReasonOf(task({ abstention: true, type: 'single-session-preference' }))).toBe('abstention');
    expect(residualReasonOf(task({ type: 'single-session-preference' }))).toBe('preference');
    expect(residualReasonOf(task({ tokens: [] }))).toBe('tokenless');
    expect(residualReasonOf(task({}))).toBe('answerable');
  });

  it('maps every class to exactly one mechanism', () => {
    expect(residualMechanismOf('full')).toBe('comprehension');
    expect(residualMechanismOf('unscored')).toBe('excluded');
    expect(residualMechanismOf('truncated')).toBe('coverage');
    expect(residualMechanismOf('unretGold')).toBe('coverage');
    expect(residualMechanismOf('unretOther')).toBe('coverage');
    expect(residualMechanismOf('computed')).toBe('coverage');
    expect(residualMechanismOf('numeric')).toBe('coverage');
  });

  it('exposes the registered candidate order and gates', () => {
    expect(RESIDUAL_LEDGER_CANDIDATES).toEqual(['read-rehearsal', 'write-fact-index', 'abstention-policy']);
    expect(RESIDUAL_LEDGER_GATES).toEqual({ ceilingGatePp: 1.5, segmentGate: 8, abstentionHarmShareGate: 0.2 });
  });
});

describe('residual ledger record', () => {
  it('rebuilds the pair ledger and the mechanism split from the rows', () => {
    const fixture = fixtureOf(twelveRows());
    const record = buildResidualLedgerRecord(fixture, SOURCE);
    expect(record.schema).toBe(LME_RESIDUAL_LEDGER_SCHEMA);
    expect(record.metric).toBe(LME_RESIDUAL_LEDGER_METRIC);
    expect(record.cost).toEqual({ calls: 0, cny: 0 });
    expect(record.pair.baselineCorrect).toBe(4);
    expect(record.pair.treatmentCorrect).toBe(3);
    expect(record.pair.gains).toBe(2);
    expect(record.pair.losses).toBe(3);
    expect(record.pair.net).toBe(-1);
    expect(record.pair.harmRatePp).toBe(75);
    expect(record.pair.gainRatePp).toBe(25);
    expect(record.pair.gainsByType).toEqual({ 'multi-session': 2 });
    expect(record.pair.lossesByType).toEqual({ 'temporal-reasoning': 1, 'multi-session': 1, 'single-session-user': 1 });
    expect(record.pair.classPreservingGains).toBe(2);
    expect(record.pair.classPreservingLosses).toBe(3);
    expect(record.pair.abstentionLosses).toBe(2);
    expect(record.pair.lossRows).toEqual([
      { id: 'm5', type: 'temporal-reasoning', reason: 'abstention', fromClass: 'unscored', toClass: 'unscored', charsDelta: 0 },
      { id: 'm6', type: 'multi-session', reason: 'abstention', fromClass: 'unscored', toClass: 'unscored', charsDelta: 0 },
      { id: 'm7', type: 'single-session-user', reason: 'answerable', fromClass: 'full', toClass: 'full', charsDelta: 0 },
    ]);
    expect(record.residual.misses).toBe(9);
    expect(record.residual.byClass).toEqual({
      truncated: 1,
      unretGold: 0,
      unretOther: 0,
      computed: 0,
      numeric: 1,
      full: 3,
      unscored: 4,
    });
    expect(record.residual.byReason).toEqual({ abstention: 2, preference: 1, tokenless: 1, answerable: 5 });
    expect(record.residual.mechanism).toEqual({ comprehension: 3, coverage: 2, excluded: 4 });
    expect(record.residual.comprehensionByType).toEqual({
      'multi-session': 1,
      'single-session-user': 1,
      'knowledge-update': 1,
    });
    expect(record.residual.coverageByClass).toEqual({ truncated: 1, numeric: 1 });
    expect(record.residual.deterministicWrong).toBe(7);
    expect(record.residual.judgeOnlyWrong).toBe(1);
    expect(record.residual.answerUnparsed).toBe(1);
    expect(record.verdict.largestMechanism).toBe('excluded');
    expect(record.verdict.abstentionHarmShare).toBe(0.6667);
    expect(record.verdict.memoryOverturnsRefusal).toBe(true);
    expect(record.verdict.qualifyingCandidates).toEqual([]);
    expect(record.verdict.recommended).toBeNull();
    expect(record.verdict.bestCeilingPp).toBe(0);
    expect(record.verdict.dispatchRecommended).toBe(false);
    expect(record.verdict.reason).toContain('misses: comprehension 3, coverage 2, excluded 4');
    expect(record.verdict.reason).toContain('recommended none at 0 pp');
    expect(record.limitations).toHaveLength(6);
  });

  it('counts candidate targets and requires both the ceiling and the segment gate', () => {
    const rows = twelveRows();
    const record = buildResidualLedgerRecord(fixtureOf(rows), SOURCE);
    const byId = new Map(record.candidates.map((candidate) => [candidate.id, candidate] as const));
    expect(byId.get('read-rehearsal')).toEqual({
      id: 'read-rehearsal',
      side: 'read',
      extraCall: false,
      targetedMisses: 4,
      ceilingPp: 33.33,
      qualifies: false,
    });
    expect(byId.get('write-fact-index')!.targetedMisses).toBe(2);
    expect(byId.get('write-fact-index')!.extraCall).toBe(true);
    expect(byId.get('abstention-policy')!.targetedMisses).toBe(3);
    expect(byId.get('abstention-policy')!.ceilingPp).toBe(25);
  });

  it('recommends the qualifying candidate with the highest ceiling', () => {
    const rows: ResidualLedgerRow[] = [];
    for (let index = 0; index < 20; index += 1) {
      const full = index < 12;
      rows.push(
        row(
          `q${index}`,
          'multi-session',
          'answerable',
          full ? 'full' : 'truncated',
          full ? 'full' : 'truncated',
          false,
          false,
        ),
      );
    }
    const record = buildResidualLedgerRecord(fixtureOf(rows), SOURCE);
    const byId = new Map(record.candidates.map((candidate) => [candidate.id, candidate] as const));
    expect(byId.get('read-rehearsal')!.ceilingPp).toBe(60);
    expect(byId.get('write-fact-index')!.ceilingPp).toBe(40);
    expect(record.verdict.qualifyingCandidates).toEqual(['read-rehearsal', 'write-fact-index']);
    expect(record.verdict.recommended).toBe('read-rehearsal');
    expect(record.verdict.bestCeilingPp).toBe(60);
    expect(record.verdict.reason).toContain('recommended read-rehearsal at 60 pp');
  });

  it('breaks a ceiling tie against the extra-call candidate', () => {
    const rows: ResidualLedgerRow[] = [];
    for (let index = 0; index < 16; index += 1) {
      const full = index < 8;
      rows.push(row(`q${index}`, 'multi-session', 'answerable', full ? 'full' : 'truncated', full ? 'full' : 'truncated', false, false));
    }
    const record = buildResidualLedgerRecord(fixtureOf(rows), SOURCE);
    expect(record.verdict.qualifyingCandidates).toEqual(['read-rehearsal', 'write-fact-index']);
    expect(record.verdict.recommended).toBe('read-rehearsal');
  });

  it('breaks a ceiling tie between two call-free candidates by table order', () => {
    const rows: ResidualLedgerRow[] = [];
    for (let index = 0; index < 16; index += 1) {
      const full = index < 8;
      rows.push(
        row(
          `q${index}`,
          full ? 'multi-session' : 'single-session-preference',
          full ? 'answerable' : 'preference',
          full ? 'full' : 'unscored',
          full ? 'full' : 'unscored',
          false,
          false,
        ),
      );
    }
    const record = buildResidualLedgerRecord(fixtureOf(rows), SOURCE);
    expect(record.verdict.qualifyingCandidates).toEqual(['read-rehearsal', 'abstention-policy']);
    expect(record.verdict.recommended).toBe('read-rehearsal');
  });

  it('applies the abstention harm gate at the registered boundary', () => {
    const atGate = [
      row('l1', 'temporal-reasoning', 'abstention', 'unscored', 'unscored', true, false),
      row('l2', 'multi-session', 'answerable', 'full', 'full', true, false),
      row('l3', 'multi-session', 'answerable', 'full', 'full', true, false),
      row('l4', 'multi-session', 'answerable', 'full', 'full', true, false),
      row('l5', 'multi-session', 'answerable', 'full', 'full', true, false),
    ];
    const at = buildResidualLedgerRecord(fixtureOf(atGate), SOURCE);
    expect(at.verdict.abstentionHarmShare).toBe(0.2);
    expect(at.verdict.memoryOverturnsRefusal).toBe(true);
    const below = [...atGate, row('l6', 'multi-session', 'answerable', 'full', 'full', true, false)];
    const off = buildResidualLedgerRecord(fixtureOf(below), SOURCE);
    expect(off.verdict.abstentionHarmShare).toBe(0.1667);
    expect(off.verdict.memoryOverturnsRefusal).toBe(false);
  });

  it('reports zero rates when a denominator is empty', () => {
    const rows = [
      row('c1', 'multi-session', 'answerable', 'full', 'full', true, true),
      row('c2', 'multi-session', 'answerable', 'full', 'full', true, true),
    ];
    const record = buildResidualLedgerRecord(fixtureOf(rows), SOURCE);
    expect(record.pair.gains).toBe(0);
    expect(record.pair.losses).toBe(0);
    expect(record.pair.harmRatePp).toBe(0);
    expect(record.pair.gainRatePp).toBe(0);
    expect(record.verdict.abstentionHarmShare).toBe(0);
    expect(record.verdict.memoryOverturnsRefusal).toBe(false);
    expect(record.residual.misses).toBe(0);
    expect(record.residual.byClass.full).toBe(0);
  });

  it('checks the stored record against a rebuilt one', () => {
    const fixture = fixtureOf(twelveRows());
    const record = buildResidualLedgerRecord(fixture, SOURCE);
    expect(() => checkResidualLedgerRecord(record, fixture, SOURCE)).not.toThrow();
    const badSchema = { ...record, schema: 'x' } as unknown as ResidualLedgerRecord;
    expect(() => checkResidualLedgerRecord(badSchema, fixture, SOURCE)).toThrow(/schema mismatch/);
    const badSource = { ...record, source: { ...SOURCE, sha256: 'e'.repeat(64) } };
    expect(() => checkResidualLedgerRecord(badSource, fixture, SOURCE)).toThrow(/source sha256 mismatch/);
    const drifted = { ...record, verdict: { ...record.verdict, gains: 99 } };
    expect(() => checkResidualLedgerRecord(drifted, fixture, SOURCE)).toThrow(/record drifted from inputs/);
  });

  it('prints the ledger as stdout lines', () => {
    const record = buildResidualLedgerRecord(fixtureOf(twelveRows()), SOURCE);
    const lines = residualLedgerLines(record);
    expect(lines).toHaveLength(9);
    expect(lines[0]).toBe(`metric: ${LME_RESIDUAL_LEDGER_METRIC}`);
    expect(lines[1]).toContain('baseline cortex-notes-window-stem-time-budget32k 33.33 pp (4/12)');
    expect(lines[2]).toContain('gains 2, losses 3, net -1');
    expect(lines[2]).toContain('class-preserving gains 2, losses 3');
    expect(lines[3]).toContain('misses 9 — comprehension 3, coverage 2, excluded 4 (largest excluded)');
    expect(lines[4]).toContain('candidate read-rehearsal (read, extraCall false): targeted 4, ceiling 33.33 pp, qualifies false');
    expect(lines[5]).toContain('candidate write-fact-index (write, extraCall true)');
    expect(lines[6]).toContain('candidate abstention-policy (read, extraCall false): targeted 3');
    expect(lines[7]).toContain('memoryOverturnsRefusal true (share 0.6667)');
    expect(lines[7]).toContain('dispatch false');
    expect(lines[8]).toBe('cost: CNY 0, 0 calls');
  });
});

describe('residual ledger validation', () => {
  function valid(): ResidualLedgerFixture {
    return fixtureOf(twelveRows());
  }

  function mutate(change: (value: Record<string, any>) => void): () => void {
    return () => {
      const value = JSON.parse(JSON.stringify(valid())) as Record<string, any>;
      change(value);
      expect(() => validateResidualLedgerFixture(value)).toThrow();
    };
  }

  it('accepts a well-formed fixture', () => {
    const fixture = valid();
    expect(validateResidualLedgerFixture(fixture)).toBe(fixture);
  });

  it('rejects a malformed top level or dataset', () => {
    expect(() => validateResidualLedgerFixture(null)).toThrow(/fixture must be an object/);
    expect(() => validateResidualLedgerFixture([])).toThrow(/fixture must be an object/);
    mutate((value) => {
      value['schema'] = 'x';
    })();
    expect(() => validateResidualLedgerFixture({ ...valid(), schema: 'x' })).toThrow(/is not a microglia.longmemeval-residual-ledger-fixture\/1 fixture/);
    mutate((value) => {
      value['dataset']['tasks'] = 0;
    })();
    mutate((value) => {
      value['dataset']['tasks'] = 1.5;
    })();
    mutate((value) => {
      value['dataset']['name'] = '';
    })();
    mutate((value) => {
      value['dataset']['releaseSha256'] = 7;
    })();
    mutate((value) => {
      delete value['dataset'];
    })();
  });

  it('rejects malformed provenance and arms', () => {
    for (const field of [
      'releaseSha256',
      'locusPath',
      'locusSha256',
      'baselinePath',
      'baselineSha256',
      'treatmentPath',
      'treatmentSha256',
    ]) {
      mutate((value) => {
        value['provenance'][field] = '';
      })();
    }
    mutate((value) => {
      delete value['provenance'];
    })();
    mutate((value) => {
      value['arms']['baseline']['arm'] = '';
    })();
    mutate((value) => {
      value['arms']['treatment']['record'] = 5;
    })();
    mutate((value) => {
      value['arms']['baseline']['sha256'] = '';
    })();
    mutate((value) => {
      value['arms']['baseline']['tasks'] = -1;
    })();
    mutate((value) => {
      value['arms']['treatment']['correct'] = 1.2;
    })();
    mutate((value) => {
      value['arms']['baseline']['accuracyPp'] = -3;
    })();
    mutate((value) => {
      value['arms']['baseline'] = 'x';
    })();
    mutate((value) => {
      delete value['arms'];
    })();
  });

  it('rejects malformed rows and cells', () => {
    mutate((value) => {
      value['rows'] = [];
    })();
    mutate((value) => {
      value['rows'] = 'x';
    })();
    mutate((value) => {
      value['rows'][0]['id'] = '';
    })();
    mutate((value) => {
      value['rows'][0]['type'] = '';
    })();
    mutate((value) => {
      value['rows'][0]['reason'] = 'other';
    })();
    mutate((value) => {
      value['rows'][0]['baseline']['taskClass'] = 'mystery';
    })();
    mutate((value) => {
      value['rows'][0]['treatment']['taskClass'] = 'mystery';
    })();
    mutate((value) => {
      value['rows'][0]['baseline']['correct'] = 'yes';
    })();
    mutate((value) => {
      value['rows'][0]['treatment']['chars'] = -1;
    })();
    mutate((value) => {
      value['rows'][0]['baseline']['deterministicCorrect'] = 1;
    })();
    mutate((value) => {
      value['rows'][0]['treatment']['verdict'] = 'maybe';
    })();
    mutate((value) => {
      value['rows'][0]['baseline'] = null;
    })();
    mutate((value) => {
      value['rows'][0] = 'x';
    })();
  });
});

function itemOf(
  id: string,
  rendered: string,
  correct: boolean,
  extras: Record<string, unknown> = {},
): Record<string, unknown> {
  return {
    id,
    pack: { rendered },
    correct,
    judgeVerdict: correct ? 'yes' : 'no',
    deterministicCorrect: false,
    ...extras,
  };
}

function recordOf(
  arm: string,
  items: readonly Record<string, unknown>[],
  correct: number,
  extras: Record<string, unknown> = {},
): Record<string, unknown> {
  return {
    schema: MEMORY_LANE_DISPATCH_SCHEMA,
    lane: 'longmemeval-s',
    arm,
    totals: { tasks: items.length, correct },
    items,
    ...extras,
  };
}

function locusTask(
  id: string,
  type: string,
  answerSessions: readonly string[],
  tokens: readonly { readonly token: string; readonly numeric?: boolean; readonly sessions: readonly string[] }[],
  abstention = false,
): LmeFactLocusTask {
  return {
    id,
    type,
    answerSessions,
    abstention,
    tokens: tokens.map((token) => ({
      hash: tokenHash(token.token),
      numeric: token.numeric === true,
      sessions: token.sessions,
    })),
  };
}

function deriveSample(): {
  locus: Record<string, unknown>;
  baseline: Record<string, unknown>;
  treatment: Record<string, unknown>;
  provenance: typeof PROVENANCE;
  tasks: readonly {
    readonly id: string;
    readonly rendered: string;
    readonly extras?: Record<string, unknown>;
  }[];
} {
  const tasks = [
    { id: 'q1', rendered: '- (s1) kitchen drawer keys', extras: {} },
    { id: 'q2', rendered: '- (s2) something unrelated', extras: {} },
    { id: 'q3', rendered: '- (s3) nothing to see here', extras: {} },
    { id: 'q4', rendered: '- (s4) preference text green tea', extras: {} },
    { id: 'q5', rendered: '- (s9) the answer lives here', extras: {} },
  ];
  const locus = {
    schema: LME_FACT_LOCUS_SCHEMA,
    config: {},
    dataset: { name: 'LongMemEval-S', tasks: 5, releaseSha256: 'a'.repeat(64) },
    primary: 'p',
    treatment: 'q',
    arms: [],
    tasks: [
      locusTask('q1', 'multi-session', ['s1'], [
        { token: 'kitchen', sessions: ['s1'] },
        { token: 'drawer', sessions: ['s1'] },
      ]),
      locusTask('q2', 'multi-session', ['s2'], []),
      locusTask('q3', 'temporal-reasoning', ['s3'], [{ token: 'nothing', sessions: ['s3'] }], true),
      locusTask('q4', 'single-session-preference', ['s4'], [{ token: 'tea', sessions: ['s4'] }]),
      locusTask('q5', 'multi-session', ['s9'], [{ token: 'zebra', sessions: ['s9'] }]),
    ],
  };
  const baseline = recordOf(
    'cortex-notes-window-stem-time-budget32k',
    [
      itemOf('q1', '- (s1) kitchen drawer keys', true),
      itemOf('q2', '- (s2) something unrelated', true),
      itemOf('q3', '- (s3) nothing to see here', true),
      itemOf('q4', '- (s4) preference text green tea', false),
      itemOf('q5', '- (s9) the answer lives here', false),
    ],
    3,
  );
  const treatment = recordOf(
    'cortex-notes-window-stem-time-budget48k',
    [
      itemOf('q1', '- (s1) kitchen drawer keys', false),
      itemOf('q2', '- (s2) something unrelated long answer', false),
      itemOf('q3', '- (s3) nothing to see here', true),
      itemOf('q4', '- (s4) preference text green tea', false),
      itemOf('q5', '- (s9) the answer lives here', false),
    ],
    1,
  );
  return { locus, baseline, treatment, provenance: PROVENANCE, tasks };
}

describe('residual ledger derivation', () => {
  it('re-derives both arms from committed packs and writes no text', () => {
    const sample = deriveSample();
    const fixture = deriveResidualLedgerFixture(sample.baseline, sample.treatment, sample.locus, sample.provenance);
    expect(fixture.schema).toBe(LME_RESIDUAL_LEDGER_FIXTURE_SCHEMA);
    expect(fixture.dataset).toEqual({ name: 'LongMemEval-S', tasks: 5, releaseSha256: 'a'.repeat(64) });
    expect(fixture.provenance).toEqual(PROVENANCE);
    expect(fixture.arms.baseline).toEqual({
      arm: 'cortex-notes-window-stem-time-budget32k',
      record: PROVENANCE.baselinePath,
      sha256: PROVENANCE.baselineSha256,
      tasks: 5,
      correct: 3,
      accuracyPp: 60,
    });
    expect(fixture.arms.treatment.correct).toBe(1);
    expect(fixture.arms.treatment.accuracyPp).toBe(20);
    expect(fixture.rows.map((entry) => entry.id)).toEqual(['q1', 'q2', 'q3', 'q4', 'q5']);
    expect(fixture.rows.map((entry) => entry.reason)).toEqual([
      'answerable',
      'tokenless',
      'abstention',
      'preference',
      'answerable',
    ]);
    expect(fixture.rows.map((entry) => entry.treatment.taskClass)).toEqual([
      'full',
      'unscored',
      'unscored',
      'unscored',
      'truncated',
    ]);
    expect(fixture.rows[0]!.baseline).toEqual({
      taskClass: 'full',
      correct: true,
      chars: '- (s1) kitchen drawer keys'.length,
      verdict: 'yes',
      deterministicCorrect: false,
    });
    expect(JSON.stringify(fixture)).not.toContain('kitchen');
    expect(validateResidualLedgerFixture(fixture)).toEqual(fixture);
    const record = buildResidualLedgerRecord(fixture, SOURCE);
    expect(record.pair.gains).toBe(0);
    expect(record.pair.losses).toBe(2);
    expect(record.pair.lossRows.map((loss) => loss.id)).toEqual(['q1', 'q2']);
    expect(record.residual.misses).toBe(4);
    expect(record.verdict.largestMechanism).toBe('excluded');
    expect(record.verdict.abstentionHarmShare).toBe(0);
    expect(record.verdict.memoryOverturnsRefusal).toBe(false);
  });

  it('rejects malformed locus fixtures', () => {
    const sample = deriveSample();
    expect(() => deriveResidualLedgerFixture(sample.baseline, sample.treatment, null, sample.provenance)).toThrow(
      /locus fixture must be an object/,
    );
    expect(() =>
      deriveResidualLedgerFixture(sample.baseline, sample.treatment, { tasks: [] }, sample.provenance),
    ).toThrow(/locus fixture carries no tasks/);
    expect(() =>
      deriveResidualLedgerFixture(
        sample.baseline,
        sample.treatment,
        { ...(sample.locus as Record<string, unknown>), dataset: 'x' },
        sample.provenance,
      ),
    ).toThrow(/locus fixture dataset must be an object/);
    expect(() =>
      deriveResidualLedgerFixture(
        sample.baseline,
        sample.treatment,
        { ...(sample.locus as Record<string, unknown>), dataset: { name: '', tasks: 5, releaseSha256: 'a' } },
        sample.provenance,
      ),
    ).toThrow(/locus fixture dataset.name/);
    expect(() =>
      deriveResidualLedgerFixture(
        sample.baseline,
        sample.treatment,
        { ...(sample.locus as Record<string, unknown>), dataset: { name: 'x', tasks: 5, releaseSha256: '' } },
        sample.provenance,
      ),
    ).toThrow(/locus fixture dataset.releaseSha256/);
    expect(() =>
      deriveResidualLedgerFixture(
        sample.baseline,
        sample.treatment,
        { ...(sample.locus as Record<string, unknown>), dataset: { name: 'x', tasks: 4, releaseSha256: 'a' } },
        sample.provenance,
      ),
    ).toThrow(/dataset.tasks must match its task list/);
    expect(() =>
      deriveResidualLedgerFixture(
        sample.baseline,
        sample.treatment,
        { ...(sample.locus as Record<string, unknown>), dataset: { name: 'x', tasks: -1, releaseSha256: 'a' } },
        sample.provenance,
      ),
    ).toThrow(/dataset.tasks must be a non-negative integer/);
  });

  it('rejects malformed lane records', () => {
    const sample = deriveSample();
    const derive = (baseline: unknown, treatment: unknown): ResidualLedgerFixture =>
      deriveResidualLedgerFixture(baseline, treatment, sample.locus, sample.provenance);
    expect(() => derive(null, sample.treatment)).toThrow(/baseline record must be an object/);
    expect(() =>
      derive({ ...(sample.baseline as Record<string, unknown>), schema: 'x' }, sample.treatment),
    ).toThrow(/baseline record is not a microglia.memory-lane-dispatch\/1 record/);
    expect(() =>
      derive({ ...(sample.baseline as Record<string, unknown>), lane: 'locomo' }, sample.treatment),
    ).toThrow(/baseline record is not the longmemeval-s lane/);
    expect(() =>
      derive({ ...(sample.baseline as Record<string, unknown>), items: [] }, sample.treatment),
    ).toThrow(/baseline record must carry one item per locus task/);
    expect(() =>
      derive({ ...(sample.baseline as Record<string, unknown>), items: 'x' }, sample.treatment),
    ).toThrow(/must carry one item per locus task/);
    const badItem = (extras: Record<string, unknown>): unknown => ({
      ...(sample.baseline as Record<string, unknown>),
      items: [
        { ...(sample.baseline as { items: Record<string, unknown>[] }).items[0], ...extras },
        ...(sample.baseline as { items: Record<string, unknown>[] }).items.slice(1),
      ],
    });
    expect(() => derive(badItem({ id: '' }), sample.treatment)).toThrow(/baseline record.items\[0\].id/);
    expect(() => derive(badItem({ pack: null }), sample.treatment)).toThrow(/items\[0\].pack must be an object/);
    expect(() => derive(badItem({ pack: { rendered: '' } }), sample.treatment)).toThrow(/items\[0\].pack.rendered/);
    expect(() => derive(badItem({ correct: 'yes' }), sample.treatment)).toThrow(/items\[0\].correct must be a boolean/);
    expect(() => derive(badItem({ deterministicCorrect: 1 }), sample.treatment)).toThrow(
      /items\[0\].deterministicCorrect must be a boolean/,
    );
    expect(() => derive(badItem({ judgeVerdict: 'maybe' }), sample.treatment)).toThrow(
      /items\[0\].judgeVerdict must be one of yes\/no\/unparsed/,
    );
    expect(() => derive(badItem({ id: 'other' }), sample.treatment)).toThrow(/records have no item for task/);
    const trtMissing = {
      ...(sample.treatment as Record<string, unknown>),
      items: (sample.treatment as { items: Record<string, unknown>[] }).items.map((item, index) =>
        index === 0 ? { ...item, id: 'other' } : item,
      ),
    };
    expect(() => derive(sample.baseline, trtMissing)).toThrow(/records have no item for task/);
  });

  it('rejects malformed arm totals', () => {
    const sample = deriveSample();
    const derive = (baseline: unknown): ResidualLedgerFixture =>
      deriveResidualLedgerFixture(baseline, sample.treatment, sample.locus, sample.provenance);
    expect(() =>
      derive({ ...(sample.baseline as Record<string, unknown>), arm: '' }),
    ).toThrow(/baseline record.arm/);
    expect(() =>
      derive({ ...(sample.baseline as Record<string, unknown>), totals: null }),
    ).toThrow(/baseline record.totals must be an object/);
    expect(() =>
      derive({
        ...(sample.baseline as Record<string, unknown>),
        totals: { tasks: 5, correct: 9 },
      }),
    ).toThrow(/baseline record totals are inconsistent/);
    expect(() =>
      derive({
        ...(sample.baseline as Record<string, unknown>),
        totals: { tasks: 0, correct: 0 },
      }),
    ).toThrow(/baseline record totals are inconsistent/);
    expect(() =>
      derive({
        ...(sample.baseline as Record<string, unknown>),
        totals: { tasks: -1, correct: 0 },
      }),
    ).toThrow(/baseline record.totals.tasks must be a non-negative integer/);
    expect(() =>
      derive({
        ...(sample.baseline as Record<string, unknown>),
        totals: { tasks: 5, correct: 1.5 },
      }),
    ).toThrow(/baseline record.totals.correct must be a non-negative integer/);
  });

  it('rejects a record whose items do not cover the locus tasks', () => {
    const sample = deriveSample();
    const truncated = {
      ...(sample.treatment as Record<string, unknown>),
      items: (sample.treatment as { items: Record<string, unknown>[] }).items.slice(0, 4),
    };
    expect(() => deriveResidualLedgerFixture(sample.baseline, truncated, sample.locus, sample.provenance)).toThrow(
      /treatment record must carry one item per locus task/,
    );
  });
});

describe('residual ledger content tokens', () => {
  it('keeps the tokenizer contract the derivation relies on', () => {
    expect(contentTokens('kitchen drawer keys').map(tokenHash)).toContain(tokenHash('kitchen'));
  });
});
