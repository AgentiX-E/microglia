import { describe, expect, it } from 'vitest';
import {
  READ_POLICY_SEEDED_GATE_CONFIG,
  READ_POLICY_SEEDED_GATE_LIMITATIONS,
  READ_POLICY_SEEDED_GATE_METRIC,
  READ_POLICY_SEEDED_GATE_SCHEMA,
  READ_POLICY_SEEDED_PROBE_CONFIG,
  READ_POLICY_SEEDED_PROBE_METRIC,
  READ_POLICY_SEEDED_PROBE_SCHEMA,
  buildReadPolicySeededGate,
  buildReadPolicySeededProbeRecord,
  checkReadPolicySeededGate,
  readPolicySeededGateLines,
  readPolicySeededProbeLines,
  readPolicySeededProbeTotals,
  readPolicySeededSha256,
  type MemoryReadPolicySeededRecord,
  type ReadPolicySeededGateInput,
  type ReadPolicySeededGateLabel,
  type ReadPolicySeededGateOutcome,
  type ReadPolicySeededGateRow,
  type ReadPolicySeededProbeItem,
} from '../memory-locomo-read-policy-seeded-gate.js';

function flaggedRow(
  id: string,
  category: number,
  baseCorrect: boolean,
  recordedOutcome: ReadPolicySeededGateOutcome,
  previousOutcome: ReadPolicySeededGateOutcome,
  checkLabel: ReadPolicySeededGateLabel | null,
  rescueLabel: ReadPolicySeededGateLabel | null,
  outcome: ReadPolicySeededGateOutcome,
): ReadPolicySeededGateRow {
  return {
    id,
    category: category as ReadPolicySeededGateRow['category'],
    adversarial: category === 5,
    baseCorrect,
    recordedOutcome,
    previousOutcome,
    outcome,
    checkLabel,
    rescueLabel,
  };
}

type Mode = 'hold' | 'precision' | 'promote' | 'nolabels';

function makeRows(mode: Mode): ReadPolicySeededGateRow[] {
  const rows: ReadPolicySeededGateRow[] = [];
  for (let i = 0; i < 144; i += 1) {
    rows.push(flaggedRow(`rel-${String(i)}`, i < 50 ? 1 : 2, i < 75, 'released', 'released', null, null, 'released'));
  }
  for (let i = 0; i < 89; i += 1) {
    rows.push(flaggedRow(`out-${String(i)}`, i < 30 ? 1 : 2, i < 59, 'outside', 'outside', null, null, 'outside'));
  }
  // 87 loss candidates: 27 were released by R422 (previous), 60 stayed abstained.
  for (let i = 0; i < 87; i += 1) {
    if (mode === 'nolabels') {
      rows.push(flaggedRow(`loss-${String(i)}`, 4, true, 'abstained', 'abstained', null, null, 'abstained'));
      continue;
    }
    if (i < 27) {
      rows.push(flaggedRow(`loss-${String(i)}`, 4, true, 'abstained', 'released', 'unsupported', 'supported', 'released'));
      continue;
    }
    if (mode === 'promote' || (mode === 'precision' && i < 42)) {
      rows.push(flaggedRow(`loss-${String(i)}`, 4, true, 'abstained', 'abstained', 'supported', null, 'outside'));
    } else {
      rows.push(flaggedRow(`loss-${String(i)}`, 4, true, 'abstained', 'abstained', 'unsupported', 'unsupported', 'abstained'));
    }
  }
  // 72 answerable wrong rows: 9 were released by R422 (previous).
  for (let i = 0; i < 72; i += 1) {
    if (mode === 'nolabels') {
      rows.push(flaggedRow(`aw-${String(i)}`, 3, false, 'abstained', 'abstained', null, null, 'abstained'));
    } else if (i < 9) {
      rows.push(flaggedRow(`aw-${String(i)}`, 3, false, 'abstained', 'released', 'unsupported', 'supported', 'released'));
    } else {
      rows.push(flaggedRow(`aw-${String(i)}`, 3, false, 'abstained', 'abstained', 'unsupported', 'unsupported', 'abstained'));
    }
  }
  // 251 gain candidates: 3 were lost to outside by R422 (previous), 248 stayed abstained.
  for (let i = 0; i < 251; i += 1) {
    if (mode === 'nolabels') {
      rows.push(flaggedRow(`gain-${String(i)}`, 5, false, 'abstained', 'abstained', null, null, 'abstained'));
    } else if (i < 3) {
      rows.push(flaggedRow(`gain-${String(i)}`, 5, false, 'abstained', 'outside', 'supported', null, 'outside'));
    } else {
      rows.push(flaggedRow(`gain-${String(i)}`, 5, false, 'abstained', 'abstained', 'unsupported', 'unsupported', 'abstained'));
    }
  }
  // 24 adversarial base-correct rows: 1 was outside by R422 (previous).
  for (let i = 0; i < 24; i += 1) {
    if (mode === 'nolabels') {
      rows.push(flaggedRow(`abt-${String(i)}`, 5, true, 'abstained', 'abstained', null, null, 'abstained'));
    } else if (i < 1) {
      rows.push(flaggedRow(`abt-${String(i)}`, 5, true, 'abstained', 'outside', 'supported', null, 'outside'));
    } else {
      rows.push(flaggedRow(`abt-${String(i)}`, 5, true, 'abstained', 'abstained', 'unsupported', 'unsupported', 'abstained'));
    }
  }
  return rows;
}

function gateInput(rows: ReadPolicySeededGateRow[]): ReadPolicySeededGateInput {
  return {
    schema: READ_POLICY_SEEDED_GATE_SCHEMA,
    source: { path: 'fixture.json', sha256: 'b'.repeat(64) },
    config: { ...READ_POLICY_SEEDED_GATE_CONFIG },
    sources: [
      {
        record: 'eval/results/record.json',
        recordSha256: 'c'.repeat(64),
        previousFixture: 'eval/fixtures/previous.json',
        previousFixtureSha256: 'd'.repeat(64),
        headroomFixture: 'eval/fixtures/headroom.json',
        headroomFixtureSha256: 'e'.repeat(64),
        probe: 'eval/results/probe.json',
        probeSha256: 'f'.repeat(64),
        fixture: 'locomo-full.json',
        fixtureSha256: '1'.repeat(64),
        derivedBy: 'pnpm derive',
      },
    ],
    probe: { calls: 434, promptTokens: 1000, cachedTokens: 0, completionTokens: 100, usd: 0.01, cny: 0.072 },
    rows,
    reference: ['reference'],
    notes: ['note'],
  };
}

function probeItem(
  id: string,
  stage: 'check' | 'rescue',
  label: ReadPolicySeededGateLabel,
  band: 'peak' | 'off_peak' = 'off_peak',
): ReadPolicySeededProbeItem {
  return {
    id,
    stage,
    promptSha256: 'a'.repeat(64),
    promptChars: 100,
    reply: label === 'supported' ? 'SUPPORTED' : label === 'unsupported' ? 'UNSUPPORTED' : 'maybe',
    label,
    usage: { promptTokens: 100000, cachedTokens: 0, completionTokens: 5000 },
    band,
    calls: 1,
  };
}

function probeParts(
  items: ReadPolicySeededProbeItem[],
  overrides: Partial<Parameters<typeof buildReadPolicySeededProbeRecord>[0]> = {},
): Parameters<typeof buildReadPolicySeededProbeRecord>[0] {
  return {
    config: { ...READ_POLICY_SEEDED_PROBE_CONFIG },
    model: 'deepseek-flash',
    source: { path: 'record.json', sha256: 'd'.repeat(64) },
    parent: { path: 'headroom.json', sha256: 'e'.repeat(64), rows: 434 },
    fixture: { path: 'locomo-full.json', sha256: 'f'.repeat(64), tasks: 1986 },
    ceiling: { calls: 900, cny: 3 },
    planned: 2,
    stop: 'completed',
    items,
    ...overrides,
  };
}

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

describe('R424 answer-seeded read-policy gate', () => {
  it('declares the registered schema, metric, config and limitations', () => {
    expect(READ_POLICY_SEEDED_GATE_SCHEMA).toBe('microglia.memory-locomo-read-policy-seeded-gate/1');
    expect(READ_POLICY_SEEDED_GATE_METRIC).toBe('memory-locomo-read-policy@seeded-gate/1');
    expect(READ_POLICY_SEEDED_PROBE_SCHEMA).toBe('microglia.memory-locomo-read-policy-seeded-probe/1');
    expect(READ_POLICY_SEEDED_PROBE_METRIC).toBe('memory-locomo-read-policy@seeded-probe/1');
    expect(READ_POLICY_SEEDED_GATE_CONFIG).toMatchObject({
      probeRows: 434,
      checkTurns: 4,
      rescueTurns: 4,
      turnChars: 300,
      questionWeight: 1,
      answerWeight: 2,
      lossesReductionTarget: 50,
      lossesHalfTarget: 30,
      previousFinalCorrect: 1219,
    });
    expect(READ_POLICY_SEEDED_GATE_CONFIG.categoryTasks['5']).toBe(446);
    expect(READ_POLICY_SEEDED_PROBE_CONFIG.maxOutputTokens).toBe(16);
    expect(READ_POLICY_SEEDED_GATE_LIMITATIONS).toHaveLength(4);
    expect(readPolicySeededSha256('microglia')).toMatch(/^[0-9a-f]{64}$/);
  });

  it('builds and replays a probe record, with totals recomputed from items', () => {
    const items = [
      probeItem('q1', 'check', 'supported'),
      probeItem('q2', 'check', 'unsupported', 'peak'),
      probeItem('q2', 'rescue', 'supported'),
    ];
    const record = buildReadPolicySeededProbeRecord(probeParts(items));
    expect(record.schema).toBe(READ_POLICY_SEEDED_PROBE_SCHEMA);
    expect(record.totals.calls).toBe(3);
    expect(record.totals.checkItems).toBe(2);
    expect(record.totals.rescueItems).toBe(1);
    expect(record.totals.supported).toBe(2);
    expect(record.totals.unsupported).toBe(1);
    expect(record.totals.unparsed).toBe(0);
    expect(record.totals.promptTokens).toBe(300000);
    expect(record.totals.cny).toBe(Math.round(record.totals.usd * 7.2 * 10000) / 10000);
    expect(record.verdicts).toEqual({
      ceilingRespected: true,
      planComplete: true,
      promptsHashed: true,
      labelsParsed: true,
    });
    expect(record.dispatchedRows).toBe(2);
    expect(readPolicySeededProbeLines(record)).toHaveLength(3);
    expect(readPolicySeededProbeTotals(items).usd).toBeGreaterThan(0);
    const unparsed = buildReadPolicySeededProbeRecord(
      probeParts([probeItem('q3', 'check', 'unparsed')], { planned: 1 }),
    );
    expect(unparsed.verdicts.labelsParsed).toBe(false);
    const missing = buildReadPolicySeededProbeRecord(
      probeParts(
        [{ ...probeItem('q4', 'check', 'supported'), promptSha256: 'bad', promptChars: 0 }],
        { planned: 1 },
      ),
    );
    expect(missing.verdicts.promptsHashed).toBe(false);
    const stopped = buildReadPolicySeededProbeRecord(
      probeParts([probeItem('q5', 'check', 'unsupported')], { planned: 1, stop: 'call-ceiling' }),
    );
    expect(stopped.verdicts.planComplete).toBe(false);
    const overCeiling = buildReadPolicySeededProbeRecord(
      probeParts([probeItem('q6', 'check', 'supported')], { planned: 1, ceiling: { calls: 1, cny: 0.0001 } }),
    );
    expect(overCeiling.verdicts.ceilingRespected).toBe(false);
  });

  it('rejects malformed probe parts', () => {
    const items = [probeItem('q1', 'check', 'supported')];
    const cases: [string, Parameters<typeof buildReadPolicySeededProbeRecord>[0]][] = [
      ['source', probeParts(items, { source: { path: 'x', sha256: 'bad' } })],
      ['parent', probeParts(items, { parent: { path: 'x', sha256: 'bad', rows: 1 } })],
      ['fixture', probeParts(items, { fixture: { path: 'x', sha256: 'bad', tasks: 1 } })],
      ['parent-rows', probeParts(items, { parent: { path: 'x', sha256: 'e'.repeat(64), rows: 0 } })],
      ['ceiling-calls', probeParts(items, { ceiling: { calls: 0, cny: 1 } })],
      ['ceiling-cny', probeParts(items, { ceiling: { calls: 1, cny: 0 } })],
      ['planned', probeParts(items, { planned: 0 })],
      ['item-id', probeParts([{ ...probeItem('q1', 'check', 'supported'), id: '' }])],
      ['item-stage', probeParts([{ ...probeItem('q1', 'check', 'supported'), stage: 'other' as 'check' }])],
      ['item-label', probeParts([{ ...probeItem('q1', 'check', 'supported'), label: 'other' as ReadPolicySeededGateLabel }])],
      ['duplicate', probeParts([probeItem('q1', 'check', 'supported'), probeItem('q1', 'check', 'supported')])],
      ['rescue-no-check', probeParts([probeItem('q1', 'rescue', 'supported')])],
      ['rescue-supported', probeParts([probeItem('q1', 'check', 'supported'), probeItem('q1', 'rescue', 'supported')])],
      ['missing-rescue', probeParts([probeItem('q1', 'check', 'unsupported')], { planned: 1 })],
      ['config', probeParts(items, { config: { ...READ_POLICY_SEEDED_PROBE_CONFIG, probeRows: 5 } })],
      ['config-null', probeParts(items, { config: null as unknown as typeof READ_POLICY_SEEDED_PROBE_CONFIG })],
      ['config-lane', probeParts(items, { config: { ...READ_POLICY_SEEDED_PROBE_CONFIG, lane: 'other' as 'locomo10' } })],
      ['config-arm', probeParts(items, { config: { ...READ_POLICY_SEEDED_PROBE_CONFIG, arm: '' } })],
      [
        'config-policy',
        probeParts(items, { config: { ...READ_POLICY_SEEDED_PROBE_CONFIG, readPolicy: 'none' as 'premise-rescue' } }),
      ],
    ];
    for (const [name, parts] of cases) {
      expect(() => buildReadPolicySeededProbeRecord(parts), name).toThrow(RangeError);
    }
  });

  it('prices hold, precision-candidate and promote outcomes on the 667 flagged rows', () => {
    const hold = gateInput(makeRows('hold'));
    const holdRecord = buildReadPolicySeededGate(hold, hold.source.sha256);
    expect(holdRecord.schema).toBe(READ_POLICY_SEEDED_GATE_SCHEMA);
    expect(holdRecord.metric).toBe(READ_POLICY_SEEDED_GATE_METRIC);
    expect(holdRecord.readings.n).toBe(667);
    expect(holdRecord.readings.reprobed).toBe(434);
    expect(holdRecord.readings.stagedFinalCorrect).toBe(1195);
    expect(holdRecord.readings.previousFinalCorrect).toBe(1219);
    expect(holdRecord.readings.finalCorrect).toBe(1219);
    expect(holdRecord.readings.losses).toBe(60);
    expect(holdRecord.readings.gains).toBe(248);
    expect(holdRecord.readings.previousLosses).toBe(60);
    expect(holdRecord.readings.previousGains).toBe(248);
    expect(holdRecord.readings.stagedLosses).toBe(87);
    expect(holdRecord.readings.stagedGains).toBe(251);
    expect(holdRecord.readings.decision).toBe('hold');
    expect(holdRecord.readings.criteria.beatsPrevious).toBe(false);
    expect(holdRecord.readings.pairedVsPrevious).toEqual({
      bothCorrect: 1219,
      newOnly: 0,
      previousOnly: 0,
      bothWrong: 403,
      mcnemarP: 1,
    });
    expect(holdRecord.readings.pairedVsBase).toMatchObject({
      bothCorrect: 971,
      newOnly: 248,
      previousOnly: 60,
      bothWrong: 707,
    });
    expect(holdRecord.readings.categories).toHaveLength(5);
    expect(holdRecord.readings.categories[0]).toMatchObject({ category: 1, n: 282, baseCorrect: 116, correct: 116, net: 0 });
    expect(holdRecord.readings.categories[4]).toMatchObject({ category: 5, n: 446, baseCorrect: 44, correct: 292, net: 248 });
    expect(holdRecord.readings.sotaGapPp).toBe(33.3203);
    expect(holdRecord.verdicts.replicationVerified).toBe(true);
    expect(readPolicySeededGateLines(holdRecord)).toHaveLength(7);

    const precision = gateInput(makeRows('precision'));
    const precisionRecord = buildReadPolicySeededGate(precision, precision.source.sha256);
    expect(precisionRecord.readings.finalCorrect).toBe(1234);
    expect(precisionRecord.readings.losses).toBe(45);
    expect(precisionRecord.readings.deltaVsPrevious).toBe(15);
    expect(precisionRecord.readings.deltaVsPreviousPp).toBe(0.7553);
    expect(precisionRecord.readings.pairedVsPrevious).toMatchObject({ newOnly: 15, previousOnly: 0, bothCorrect: 1219 });
    expect(precisionRecord.readings.criteria.beatsPrevious).toBe(true);
    expect(precisionRecord.readings.criteria.lossesReduced).toBe(true);
    expect(precisionRecord.readings.criteria.lossesHalved).toBe(false);
    expect(precisionRecord.readings.criteria.mcnemarSignificantVsPrevious).toBe(true);
    expect(precisionRecord.readings.criteria.perCategoryNetNonNegative).toBe(false);
    expect(precisionRecord.readings.decision).toBe('precision-candidate');
    expect(precisionRecord.readings.failedCriteria).toEqual(['lossesHalved', 'perCategoryNetNonNegative']);

    const promote = gateInput(makeRows('promote'));
    const promoteRecord = buildReadPolicySeededGate(promote, promote.source.sha256);
    expect(promoteRecord.readings.finalCorrect).toBe(1279);
    expect(promoteRecord.readings.losses).toBe(0);
    expect(promoteRecord.readings.decision).toBe('promote');
    expect(promoteRecord.readings.failedCriteria).toEqual([]);
    expect(promoteRecord.readings.categories.every((entry) => entry.netNonNegative)).toBe(true);
    expect(readPolicySeededGateLines(promoteRecord)).toHaveLength(7);

    const noLabels = gateInput(makeRows('nolabels'));
    const noLabelsRecord = buildReadPolicySeededGate(noLabels, noLabels.source.sha256);
    expect(noLabelsRecord.readings.labelCount).toBe(0);
    expect(noLabelsRecord.readings.unparsedRate).toBe(0);
    expect(noLabelsRecord.readings.reprobed).toBe(0);
    expect(noLabelsRecord.verdicts.rowsAlignWithPrevious).toBe(false);
    expect(noLabelsRecord.verdicts.reprobeMatchesAbstained).toBe(true);
    expect(noLabelsRecord.readings.decision).toBe('hold');
  });

  it('rejects every malformed gate input field', () => {
    const base = gateInput(makeRows('precision'));
    const cases: [string, (input: ReadPolicySeededGateInput) => void][] = [
      ['schema', (input) => { (input as { schema: string }).schema = 'other/1'; }],
      ['source', (input) => { (input.source as { sha256: string }).sha256 = 'bad'; }],
      ['config-null', (input) => { (input as unknown as { config: unknown }).config = null; }],
      ['lane', (input) => { (input.config as { lane: string }).lane = 'other'; }],
      ['arm-type', (input) => { (input.config as { arm: unknown }).arm = 5; }],
      ['arm-empty', (input) => { (input.config as { arm: string }).arm = ''; }],
      ['readPolicy', (input) => { (input.config as { readPolicy: string }).readPolicy = 'none'; }],
      ['numeric', (input) => { (input.config as { splitTasks: number }).splitTasks = 1; }],
      ['table-missing', (input) => { (input.config as unknown as { categoryTasks: unknown }).categoryTasks = null; }],
      ['table-value', (input) => { (input.config.categoryStagedFinal as { '1': number })['1'] = 1; }],
      ['previous-table', (input) => { (input.config.categoryPreviousFinal as { '1': number })['1'] = 1; }],
      ['probe-null', (input) => { (input as unknown as { probe: unknown }).probe = null; }],
      ['probe-int', (input) => { (input.probe as { calls: number }).calls = -1; }],
      ['probe-float', (input) => { (input.probe as { calls: unknown }).calls = 1.5; }],
      ['probe-usd', (input) => { (input.probe as { usd: number }).usd = -1; }],
      ['probe-usd-type', (input) => { (input.probe as { usd: unknown }).usd = '1'; }],
      ['reference', (input) => { (input as unknown as { reference: unknown }).reference = [1]; }],
      ['notes', (input) => { (input as unknown as { notes: unknown }).notes = 'note'; }],
      ['sources-empty', (input) => { (input as unknown as { sources: unknown }).sources = []; }],
      ['source-record', (input) => { (input.sources[0] as { record: string }).record = 7 as unknown as string; }],
      ['source-record-sha', (input) => { (input.sources[0] as { recordSha256: string }).recordSha256 = 'x'; }],
      ['source-previous', (input) => { (input.sources[0] as { previousFixture: string }).previousFixture = 7 as unknown as string; }],
      ['source-previous-sha', (input) => { (input.sources[0] as { previousFixtureSha256: string }).previousFixtureSha256 = 'x'; }],
      ['source-headroom', (input) => { (input.sources[0] as { headroomFixture: string }).headroomFixture = 7 as unknown as string; }],
      ['source-headroom-sha', (input) => { (input.sources[0] as { headroomFixtureSha256: string }).headroomFixtureSha256 = 'x'; }],
      ['source-probe', (input) => { (input.sources[0] as { probe: string }).probe = 7 as unknown as string; }],
      ['source-probe-sha', (input) => { (input.sources[0] as { probeSha256: string }).probeSha256 = 'x'; }],
      ['source-fixture', (input) => { (input.sources[0] as { fixture: string }).fixture = 7 as unknown as string; }],
      ['source-fixture-sha', (input) => { (input.sources[0] as { fixtureSha256: string }).fixtureSha256 = 'x'; }],
      ['rows-empty', (input) => { (input as unknown as { rows: unknown }).rows = []; }],
      ['row-null', (input) => { (input.rows as unknown[])[0] = null; }],
      ['row-id', (input) => { (input.rows[0] as { id: string }).id = ''; }],
      ['row-category', (input) => { (input.rows[0] as { category: number }).category = 6; }],
      ['row-adv-type', (input) => { (input.rows[0] as { adversarial: unknown }).adversarial = 'no'; }],
      ['row-adv-partition', (input) => { (input.rows[0] as { adversarial: boolean }).adversarial = true; }],
      ['row-base', (input) => { (input.rows[0] as { baseCorrect: unknown }).baseCorrect = 'yes'; }],
      ['row-recorded', (input) => { (input.rows[0] as { recordedOutcome: string }).recordedOutcome = 'maybe'; }],
      ['row-previous', (input) => { (input.rows[0] as { previousOutcome: string }).previousOutcome = 'maybe'; }],
      ['row-outcome', (input) => { (input.rows[0] as { outcome: string }).outcome = 'maybe'; }],
      ['row-check', (input) => { (input.rows[0] as { checkLabel: string }).checkLabel = 'maybe'; }],
      ['row-rescue', (input) => { (input.rows[0] as { rescueLabel: string }).rescueLabel = 'maybe'; }],
      ['row-null-check-rescue', (input) => {
        const row = input.rows.find((entry) => entry.checkLabel === null)!;
        (row as { rescueLabel: string | null }).rescueLabel = 'supported';
      }],
      ['row-null-check-outcome', (input) => {
        const row = input.rows.find((entry) => entry.checkLabel === null)!;
        (row as { outcome: string }).outcome = 'outside';
      }],
      ['row-null-check-previous', (input) => {
        const row = input.rows.find((entry) => entry.checkLabel === null)!;
        (row as { previousOutcome: string }).previousOutcome = 'abstained';
      }],
      ['row-unsupported-no-rescue', (input) => {
        const row = input.rows.find((entry) => entry.checkLabel === 'unsupported')!;
        (row as { rescueLabel: string | null }).rescueLabel = null;
      }],
      ['row-unsupported-outcome', (input) => {
        const row = input.rows.find((entry) => entry.checkLabel === 'unsupported' && entry.outcome === 'abstained')!;
        (row as { outcome: string }).outcome = 'released';
      }],
      ['row-unsupported-rescued-outcome', (input) => {
        const row = input.rows.find((entry) => entry.checkLabel === 'unsupported' && entry.outcome === 'released')!;
        (row as { outcome: string }).outcome = 'abstained';
      }],
      ['row-supported-rescue', (input) => {
        const row = input.rows.find((entry) => entry.checkLabel === 'supported')!;
        (row as { rescueLabel: string | null }).rescueLabel = 'supported';
      }],
      ['row-supported-outcome', (input) => {
        const row = input.rows.find((entry) => entry.checkLabel === 'supported')!;
        (row as { outcome: string }).outcome = 'abstained';
      }],
      ['duplicate', (input) => { (input.rows[1] as { id: string }).id = input.rows[0]!.id; }],
    ];
    for (const [name, mutate] of cases) {
      const input = clone(base);
      mutate(input);
      expect(() => buildReadPolicySeededGate(input, input.source.sha256), name).toThrow(RangeError);
    }
    expect(() => buildReadPolicySeededGate(clone(base), 'c'.repeat(64))).toThrow(RangeError);
    const input = gateInput(makeRows('hold'));
    const record = buildReadPolicySeededGate(input, input.source.sha256);
    expect(() => checkReadPolicySeededGate(record, input, input.source.sha256)).not.toThrow();
    expect(() =>
      checkReadPolicySeededGate(
        { ...record, schema: 'microglia.other/1' } as MemoryReadPolicySeededRecord,
        input,
        input.source.sha256,
      ),
    ).toThrow('record schema mismatch');
    expect(() =>
      checkReadPolicySeededGate(
        { ...record, readings: { ...record.readings, n: 666 } } as MemoryReadPolicySeededRecord,
        input,
        input.source.sha256,
      ),
    ).toThrow('does not recompute');
    const custom = buildReadPolicySeededGate({ ...clone(base), metric: 'custom/metric/1' }, base.source.sha256);
    expect(custom.metric).toBe('custom/metric/1');
  });

  it('accepts a supported rescue and prices a previous-only regression', () => {
    const rows = makeRows('hold');
    const rescued = rows.find((row) => row.previousOutcome === 'abstained' && row.category === 4)!;
    (rescued as { checkLabel: ReadPolicySeededGateLabel | null }).checkLabel = 'unsupported';
    (rescued as { rescueLabel: ReadPolicySeededGateLabel | null }).rescueLabel = 'supported';
    (rescued as { outcome: string }).outcome = 'released';
    const regressed = rows.find((row) => row.previousOutcome === 'abstained' && row.category === 5 && !row.baseCorrect)!;
    (regressed as { checkLabel: ReadPolicySeededGateLabel | null }).checkLabel = 'supported';
    (regressed as { rescueLabel: ReadPolicySeededGateLabel | null }).rescueLabel = null;
    (regressed as { outcome: string }).outcome = 'outside';
    const input = gateInput(rows);
    const record = buildReadPolicySeededGate(input, input.source.sha256);
    expect(record.readings.losses).toBe(59);
    expect(record.readings.pairedVsPrevious.previousOnly).toBe(1);
    expect(record.readings.pairedVsPrevious.newOnly).toBe(1);
    expect(readPolicySeededGateLines(record).some((line) => line.includes('previousOnly=1'))).toBe(true);
  });

  it('marks a re-probed row that was not abstained as a failed reprobe verdict', () => {
    const rows = makeRows('hold');
    const released = rows.find((row) => row.recordedOutcome === 'released')!;
    (released as { checkLabel: ReadPolicySeededGateLabel | null }).checkLabel = 'supported';
    (released as { outcome: string }).outcome = 'outside';
    const input = gateInput(rows);
    const record = buildReadPolicySeededGate(input, input.source.sha256);
    expect(record.readings.reprobed).toBe(435);
    expect(record.verdicts.reprobeMatchesAbstained).toBe(false);
    expect(record.verdicts.rowsAlignWithPrevious).toBe(false);
    expect(record.verdicts.replicationVerified).toBe(false);
  });
});
