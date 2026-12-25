import { describe, expect, it } from 'vitest';
import {
  READ_POLICY_HEADROOM_CONFIG,
  READ_POLICY_HEADROOM_LIMITATIONS,
  READ_POLICY_HEADROOM_METRIC,
  READ_POLICY_HEADROOM_SCHEMA,
  READ_POLICY_HEADROOM_STRATA,
  buildReadPolicyHeadroomGate,
  checkReadPolicyHeadroomGate,
  readPolicyHeadroomGateLines,
  readPolicyHeadroomSha256,
  type MemoryReadPolicyHeadroomRecord,
  type ReadPolicyHeadroomCategory,
  type ReadPolicyHeadroomInput,
  type ReadPolicyHeadroomOutcome,
  type ReadPolicyHeadroomRow,
} from '../memory-locomo-read-policy-headroom-gate.js';

function sha256Hex(text: string): string {
  return 'a'.repeat(64);
}

let nextId = 0;

function makeRow(
  index: number,
  outcome: ReadPolicyHeadroomOutcome,
  overrides: Partial<ReadPolicyHeadroomRow> = {},
): ReadPolicyHeadroomRow {
  const adversarial = outcome === 'abstained' && index % 5 === 4 ? true : false;
  const baseCorrect = outcome === 'abstained' ? index % 3 === 0 : outcome === 'released' || outcome === 'outside';
  const category: ReadPolicyHeadroomCategory = adversarial ? 5 : ((index % 4) + 1) as ReadPolicyHeadroomCategory;
  return {
    id: `row-${String(nextId++)}`,
    category,
    adversarial,
    baseCorrect,
    outcome,
    packHasGold: false,
    namedGoldTurns: 0,
    anyOverlapTurns: 2,
    namedOverlapTurns: 1,
    currentCheckGold: false,
    currentRescueGold: false,
    widerCheckGold: false,
    widerRescueGold: false,
    widerCheckAddsTurn: false,
    widerRescueAddsTurn: false,
    ...overrides,
  };
}

function positiveRows(): ReadPolicyHeadroomRow[] {
  nextId = 0;
  const rows: ReadPolicyHeadroomRow[] = [];
  for (let i = 0; i < 144; i += 1) rows.push(makeRow(i, 'released'));
  for (let i = 0; i < 89; i += 1) rows.push(makeRow(i, 'outside'));
  // 87 loss: answerable, base correct, abstained.
  for (let i = 0; i < 87; i += 1) {
    rows.push(
      makeRow(i, 'abstained', {
        adversarial: false,
        baseCorrect: true,
        category: 1,
        packHasGold: i < 81,
        currentCheckGold: i < 31,
        currentRescueGold: i < 25,
        widerCheckGold: i < 38,
        widerRescueGold: i < 47,
        widerCheckAddsTurn: true,
        widerRescueAddsTurn: true,
      }),
    );
  }
  // 251 gain: adversarial, base wrong, abstained.
  for (let i = 0; i < 251; i += 1) {
    rows.push(makeRow(i, 'abstained', { adversarial: true, baseCorrect: false, category: 5 }));
  }
  // 72 abstained answerable wrong.
  for (let i = 0; i < 72; i += 1) {
    rows.push(makeRow(i, 'abstained', { adversarial: false, baseCorrect: false, category: 2 }));
  }
  // 24 abstained adversarial base correct.
  for (let i = 0; i < 24; i += 1) {
    rows.push(makeRow(i, 'abstained', { adversarial: true, baseCorrect: true, category: 5 }));
  }
  return rows;
}

function positiveInput(rows: ReadPolicyHeadroomRow[] = positiveRows()): ReadPolicyHeadroomInput {
  return {
    schema: READ_POLICY_HEADROOM_SCHEMA,
    source: { path: 'fixture.json', sha256: 'b'.repeat(64) },
    config: { ...READ_POLICY_HEADROOM_CONFIG },
    sources: [
      {
        record: 'eval/results/record.json',
        recordSha256: sha256Hex('record'),
        fixture: 'locomo-full.json',
        fixtureSha256: sha256Hex('locomo'),
        derivedBy: 'pnpm derive',
      },
    ],
    probe: {
      rows: 434,
      maxCalls: 868,
      checkPromptChars: 560247,
      rescuePromptChars: 483405,
      maxCheckPromptChars: 1729,
      maxRescuePromptChars: 1632,
      worstCaseCny: 2.4947,
      ceilingCalls: 900,
      ceilingCny: 3,
      expectedCnyLow: 0.4,
      expectedCnyHigh: 0.9,
    },
    rows,
    reference: ['reference'],
    notes: ['note'],
  };
}

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

describe('R421 read-policy evidence headroom gate', () => {
  it('declares the registered schema, metric, strata and limitations', () => {
    expect(READ_POLICY_HEADROOM_SCHEMA).toBe('microglia.memory-locomo-read-policy-headroom-gate/1');
    expect(READ_POLICY_HEADROOM_METRIC).toBe('memory-locomo-read-policy@evidence-headroom/1');
    expect(READ_POLICY_HEADROOM_STRATA).toEqual([
      'loss',
      'gain',
      'abstainedAnswerableWrong',
      'abstainedAdversarialBaseCorrect',
      'released',
      'outside',
    ]);
    expect(READ_POLICY_HEADROOM_CONFIG.probeRows).toBe(434);
    expect(READ_POLICY_HEADROOM_CONFIG.probeMaxCalls).toBe(868);
    expect(READ_POLICY_HEADROOM_CONFIG.probeCeilingCny).toBe(3);
    expect(READ_POLICY_HEADROOM_LIMITATIONS).toHaveLength(4);
    expect(readPolicyHeadroomSha256('microglia')).toMatch(/^[0-9a-f]{64}$/);
  });

  it('builds a positive synthetic record whose verdicts all hold', () => {
    const input = positiveInput();
    const record = buildReadPolicyHeadroomGate(input, input.source.sha256);
    expect(record.schema).toBe(READ_POLICY_HEADROOM_SCHEMA);
    expect(record.metric).toBe(READ_POLICY_HEADROOM_METRIC);
    expect(record.readings.n).toBe(667);
    expect(record.readings.counts).toEqual({
      loss: 87,
      gain: 251,
      abstainedAnswerableWrong: 72,
      abstainedAdversarialBaseCorrect: 24,
      released: 144,
      outside: 89,
    });
    expect(record.readings.loss).toEqual({
      packHasGold: 81,
      currentVisible: 31,
      widerVisible: 47,
      newlyVisibleCheck: 7,
      newlyVisibleRescue: 22,
      newlyVisibleEither: 16,
      unseenEvenWider: 40,
    });
    expect(record.readings.strata.gain).toEqual({
      n: 251,
      packHasGold: 0,
      currentCheckGold: 0,
      currentRescueGold: 0,
      widerCheckGold: 0,
      widerRescueGold: 0,
      widerCheckAddsTurn: 0,
      widerRescueAddsTurn: 0,
    });
    expect(record.readings.thresholds).toEqual({ lossReductionTarget: 77, lossHalfTarget: 43 });
    expect(record.verdicts).toEqual({
      rowsAlignWithStaged: true,
      goldVisibleInPackForLoss: true,
      widerEvidenceExpandsCoverage: true,
      lossHeadroomAboveTenRows: true,
      gainStratumHasNoGold: true,
      probePlanMatchesAbstained: true,
      probeWorstCaseWithinCeiling: true,
      probeExpectedRangeWithinCeiling: true,
      replicationVerified: true,
    });
    expect(readPolicyHeadroomGateLines(record)).toHaveLength(6);
  });

  it('flips each verdict when its own input drifts', () => {
    const base = positiveInput();
    const cases: [string, (input: ReadPolicyHeadroomInput) => void, keyof MemoryReadPolicyHeadroomRecord['verdicts']][] = [
      ['rows', (input) => { input.rows[0]!.outcome === 'released' && ((input.rows[0] as { outcome: ReadPolicyHeadroomOutcome }).outcome = 'outside'); }, 'rowsAlignWithStaged'],
      ['gold', (input) => { for (const row of input.rows) if (row.outcome === 'abstained' && !row.adversarial && row.baseCorrect) (row as { packHasGold: boolean }).packHasGold = false; }, 'goldVisibleInPackForLoss'],
      ['wider', (input) => { for (const row of input.rows) if (row.outcome === 'abstained' && !row.adversarial && row.baseCorrect) { (row as { widerCheckGold: boolean }).widerCheckGold = false; (row as { widerRescueGold: boolean }).widerRescueGold = false; } }, 'widerEvidenceExpandsCoverage'],
      ['headroom', (input) => { for (const row of input.rows) if (row.outcome === 'abstained' && !row.adversarial && row.baseCorrect) { (row as { currentCheckGold: boolean }).currentCheckGold = row.widerCheckGold; (row as { currentRescueGold: boolean }).currentRescueGold = row.widerRescueGold; } }, 'lossHeadroomAboveTenRows'],
      ['gainGold', (input) => { const row = input.rows.find((entry) => entry.outcome === 'abstained' && entry.adversarial && !entry.baseCorrect)!; (row as { packHasGold: boolean }).packHasGold = true; }, 'gainStratumHasNoGold'],
      ['plan', (input) => { (input.probe as { rows: number }).rows = 433; }, 'probePlanMatchesAbstained'],
      ['worst', (input) => { (input.probe as { worstCaseCny: number }).worstCaseCny = 4; }, 'probeWorstCaseWithinCeiling'],
      ['expected', (input) => { (input.probe as { expectedCnyHigh: number }).expectedCnyHigh = 4; }, 'probeExpectedRangeWithinCeiling'],
    ];
    for (const [name, mutate, verdict] of cases) {
      const input = clone(base);
      mutate(input);
      const record = buildReadPolicyHeadroomGate(input, input.source.sha256);
      expect(record.verdicts[verdict], name).toBe(false);
      expect(record.verdicts.replicationVerified, name).toBe(false);
    }
  });

  it('rejects every malformed input field', () => {
    const base = positiveInput();
    const cases: [string, (input: ReadPolicyHeadroomInput) => void][] = [
      ['schema', (input) => { (input as { schema: string }).schema = 'other/1'; }],
      ['source-shape', (input) => { (input.source as { sha256: string }).sha256 = 'not-hex'; }],
      ['config-null', (input) => { (input as unknown as { config: unknown }).config = null; }],
      ['lane', (input) => { (input.config as { lane: string }).lane = 'other'; }],
      ['arm-type', (input) => { (input.config as { arm: unknown }).arm = 7; }],
      ['arm-empty', (input) => { (input.config as { arm: string }).arm = ''; }],
      ['readPolicy', (input) => { (input.config as { readPolicy: string }).readPolicy = 'none'; }],
      ['numeric', (input) => { (input.config as { splitTasks: number }).splitTasks = 1; }],
      ['probe-null', (input) => { (input as unknown as { probe: unknown }).probe = null; }],
      ['probe-int', (input) => { (input.probe as { rows: number }).rows = -1; }],
      ['probe-int-type', (input) => { (input.probe as { rows: unknown }).rows = 1.5; }],
      ['probe-number', (input) => { (input.probe as { worstCaseCny: number }).worstCaseCny = -1; }],
      ['probe-number-type', (input) => { (input.probe as { ceilingCny: unknown }).ceilingCny = '3'; }],
      ['probe-max', (input) => { (input.probe as { maxCheckPromptChars: number }).maxCheckPromptChars = 600000; }],
      ['probe-range', (input) => { (input.probe as { expectedCnyLow: number }).expectedCnyLow = 2; }],
      ['reference', (input) => { (input as unknown as { reference: unknown }).reference = [1]; }],
      ['notes', (input) => { (input as unknown as { notes: unknown }).notes = 'note'; }],
      ['sources-empty', (input) => { (input as unknown as { sources: unknown }).sources = []; }],
      ['source-path', (input) => { (input.sources[0] as { record: string }).record = 7 as unknown as string; }],
      ['source-digest', (input) => { (input.sources[0] as { recordSha256: string }).recordSha256 = 'short'; }],
      ['rows-empty', (input) => { (input as unknown as { rows: unknown }).rows = []; }],
      ['row-null', (input) => { (input.rows as unknown[])[0] = null; }],
      ['row-id', (input) => { (input.rows[0] as { id: string }).id = ''; }],
      ['row-category', (input) => { (input.rows[0] as { category: number }).category = 6; }],
      ['row-adv-type', (input) => { (input.rows[0] as { adversarial: unknown }).adversarial = 'no'; }],
      ['row-adv-partition', (input) => { (input.rows[0] as { adversarial: boolean }).adversarial = true; }],
      ['row-base', (input) => { (input.rows[0] as { baseCorrect: unknown }).baseCorrect = 'yes'; }],
      ['row-outcome', (input) => { (input.rows[0] as { outcome: string }).outcome = 'maybe'; }],
      ['row-flag', (input) => { (input.rows[0] as { packHasGold: unknown }).packHasGold = 'yes'; }],
      ['row-count', (input) => { (input.rows[0] as { namedGoldTurns: number }).namedGoldTurns = -1; }],
      ['row-overlap', (input) => { (input.rows[0] as { namedOverlapTurns: number }).namedOverlapTurns = 5; }],
      ['duplicate', (input) => { (input.rows[1] as { id: string }).id = input.rows[0]!.id; }],
    ];
    for (const [name, mutate] of cases) {
      const input = clone(base);
      mutate(input);
      expect(() => buildReadPolicyHeadroomGate(input, input.source.sha256), name).toThrow(RangeError);
    }
    // Source sha must equal the expected digest, not only look like one.
    expect(() => buildReadPolicyHeadroomGate(clone(base), 'c'.repeat(64))).toThrow(RangeError);
    // The read checks require the digest to equal the expected one as well.
    const input = positiveInput();
    const record = buildReadPolicyHeadroomGate(input, input.source.sha256);
    expect(() => checkReadPolicyHeadroomGate(record, input, input.source.sha256)).not.toThrow();
    expect(() =>
      checkReadPolicyHeadroomGate({ ...record, schema: 'microglia.other/1' } as MemoryReadPolicyHeadroomRecord, input, input.source.sha256),
    ).toThrow('record schema mismatch');
    expect(() =>
      checkReadPolicyHeadroomGate({ ...record, readings: { ...record.readings, n: 666 } } as MemoryReadPolicyHeadroomRecord, input, input.source.sha256),
    ).toThrow('does not recompute');
    const custom = buildReadPolicyHeadroomGate({ ...clone(base), metric: 'custom/metric/1' }, base.source.sha256);
    expect(custom.metric).toBe('custom/metric/1');
  });
});
