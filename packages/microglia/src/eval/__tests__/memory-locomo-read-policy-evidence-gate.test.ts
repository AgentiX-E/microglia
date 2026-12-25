import { describe, expect, it } from 'vitest';
import {
  READ_POLICY_EVIDENCE_CONFIG,
  READ_POLICY_EVIDENCE_LIMITATIONS,
  READ_POLICY_EVIDENCE_LIMITS,
  READ_POLICY_EVIDENCE_METRIC,
  READ_POLICY_EVIDENCE_PROBE_CONFIG,
  READ_POLICY_EVIDENCE_PROBE_METRIC,
  READ_POLICY_EVIDENCE_PROBE_SCHEMA,
  READ_POLICY_EVIDENCE_SCHEMA,
  buildReadPolicyEvidenceGate,
  buildReadPolicyEvidenceProbeRecord,
  checkReadPolicyEvidenceGate,
  readPolicyEvidenceGateLines,
  readPolicyEvidenceProbeLines,
  readPolicyEvidenceProbeTotals,
  readPolicyEvidenceSha256,
  selectPolicyEvidence,
  selectWiderCheckEvidence,
  selectWiderRescueEvidence,
  type MemoryReadPolicyEvidenceRecord,
  type ReadPolicyEvidenceInput,
  type ReadPolicyEvidenceLabel,
  type ReadPolicyEvidenceOutcome,
  type ReadPolicyEvidenceProbeItem,
  type ReadPolicyEvidenceRow,
} from '../memory-locomo-read-policy-evidence-gate.js';
import type { LocomoPackTurn } from '../memory-locomo-premise-gate.js';

function sha256Hex(text: string): string {
  return 'a'.repeat(64);
}

function flaggedRow(
  id: string,
  category: number,
  baseCorrect: boolean,
  recordedOutcome: ReadPolicyEvidenceOutcome,
  checkLabel: ReadPolicyEvidenceLabel | null,
  rescueLabel: ReadPolicyEvidenceLabel | null,
  outcome: ReadPolicyEvidenceOutcome,
): ReadPolicyEvidenceRow {
  return {
    id,
    category: category as ReadPolicyEvidenceRow['category'],
    adversarial: category === 5,
    baseCorrect,
    recordedOutcome,
    outcome,
    checkLabel,
    rescueLabel,
  };
}

type Mode = 'hold' | 'precision' | 'promote' | 'nolabels';

function makeRows(mode: Mode): ReadPolicyEvidenceRow[] {
  const rows: ReadPolicyEvidenceRow[] = [];
  for (let i = 0; i < 144; i += 1) {
    rows.push(flaggedRow(`rel-${String(i)}`, i < 50 ? 1 : 2, i < 75, 'released', null, null, 'released'));
  }
  for (let i = 0; i < 89; i += 1) {
    rows.push(flaggedRow(`out-${String(i)}`, i < 30 ? 1 : 2, i < 59, 'outside', null, null, 'outside'));
  }
  for (let i = 0; i < 87; i += 1) {
    if (mode === 'nolabels') {
      rows.push(flaggedRow(`loss-${String(i)}`, 4, true, 'abstained', null, null, 'abstained'));
    } else if (mode === 'promote' || (mode === 'precision' && i < 10)) {
      const lossCategory = mode === 'promote' && i < 29 ? 3 : 4;
      rows.push(flaggedRow(`loss-${String(i)}`, lossCategory, true, 'abstained', 'supported', null, 'outside'));
    } else {
      rows.push(flaggedRow(`loss-${String(i)}`, 4, true, 'abstained', 'unsupported', 'unsupported', 'abstained'));
    }
  }
  for (let i = 0; i < 72; i += 1) {
    if (mode === 'nolabels') rows.push(flaggedRow(`aw-${String(i)}`, 3, false, 'abstained', null, null, 'abstained'));
    else rows.push(flaggedRow(`aw-${String(i)}`, 3, false, 'abstained', 'unsupported', 'unsupported', 'abstained'));
  }
  for (let i = 0; i < 251; i += 1) {
    if (mode === 'nolabels') rows.push(flaggedRow(`gain-${String(i)}`, 5, false, 'abstained', null, null, 'abstained'));
    else rows.push(flaggedRow(`gain-${String(i)}`, 5, false, 'abstained', 'unsupported', 'unsupported', 'abstained'));
  }
  for (let i = 0; i < 24; i += 1) {
    if (mode === 'nolabels') rows.push(flaggedRow(`abt-${String(i)}`, 5, true, 'abstained', null, null, 'abstained'));
    else rows.push(flaggedRow(`abt-${String(i)}`, 5, true, 'abstained', 'unsupported', 'unsupported', 'abstained'));
  }
  return rows;
}

function gateInput(rows: ReadPolicyEvidenceRow[]): ReadPolicyEvidenceInput {
  return {
    schema: READ_POLICY_EVIDENCE_SCHEMA,
    source: { path: 'fixture.json', sha256: 'b'.repeat(64) },
    config: { ...READ_POLICY_EVIDENCE_CONFIG },
    sources: [
      {
        record: 'eval/results/record.json',
        recordSha256: sha256Hex('record'),
        headroomFixture: 'eval/fixtures/headroom.json',
        headroomFixtureSha256: sha256Hex('headroom'),
        probe: 'eval/results/probe.json',
        probeSha256: sha256Hex('probe'),
        fixture: 'locomo-full.json',
        fixtureSha256: sha256Hex('locomo'),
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
  label: ReadPolicyEvidenceLabel,
  band: 'peak' | 'off_peak' = 'off_peak',
): ReadPolicyEvidenceProbeItem {
  return {
    id,
    stage,
    promptSha256: 'c'.repeat(64),
    promptChars: 100,
    reply: label === 'supported' ? 'SUPPORTED' : label === 'unsupported' ? 'UNSUPPORTED' : 'maybe',
    label,
    usage: { promptTokens: 100000, cachedTokens: 0, completionTokens: 5000 },
    band,
    calls: 1,
  };
}

function probeParts(
  items: ReadPolicyEvidenceProbeItem[],
  overrides: Partial<Parameters<typeof buildReadPolicyEvidenceProbeRecord>[0]> = {},
): Parameters<typeof buildReadPolicyEvidenceProbeRecord>[0] {
  return {
    config: { ...READ_POLICY_EVIDENCE_PROBE_CONFIG },
    model: 'deepseek-flash',
    source: { path: 'record.json', sha256: 'd'.repeat(64) },
    parent: { path: 'headroom.json', sha256: 'e'.repeat(64), rows: 667 },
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

describe('R422 read-policy evidence gate', () => {
  it('declares the registered schema, metric, limits and probe config', () => {
    expect(READ_POLICY_EVIDENCE_SCHEMA).toBe('microglia.memory-locomo-read-policy-evidence-gate/1');
    expect(READ_POLICY_EVIDENCE_METRIC).toBe('memory-locomo-read-policy@evidence-widened-probe/1');
    expect(READ_POLICY_EVIDENCE_PROBE_SCHEMA).toBe('microglia.memory-locomo-read-policy-evidence-probe/1');
    expect(READ_POLICY_EVIDENCE_PROBE_METRIC).toBe('memory-locomo-read-policy@evidence-probe/1');
    expect(READ_POLICY_EVIDENCE_LIMITS).toEqual({ checkTurns: 4, rescueTurns: 4, turnChars: 300 });
    expect(READ_POLICY_EVIDENCE_CONFIG.probeRows).toBe(434);
    expect(READ_POLICY_EVIDENCE_CONFIG.categoryTasks['5']).toBe(446);
    expect(READ_POLICY_EVIDENCE_PROBE_CONFIG.maxOutputTokens).toBe(16);
    expect(READ_POLICY_EVIDENCE_LIMITATIONS).toHaveLength(4);
    expect(readPolicyEvidenceSha256('microglia')).toMatch(/^[0-9a-f]{64}$/);
  });

  it('selects wider evidence with the stem overlap, speaker filter and truncation', () => {
    const turns: LocomoPackTurn[] = [
      { speaker: 'Bob', text: 'Alice bought a bicycle last week' },
      { speaker: 'Alice', text: 'I bought a red bicycle yesterday' },
      { speaker: 'Alice', text: 'The weather was nice' },
      { speaker: 'Bob', text: 'Bicycle shops are closed' },
      { speaker: 'Alice', text: 'Another bicycle trip is planned' },
      { speaker: 'Alice', text: 'A third bicycle story with a very long tail' },
    ];
    const question = 'What bicycle did Alice buy?';
    const speakers = ['Alice', 'Bob'];
    const any = selectPolicyEvidence(turns, question, speakers, { namedOnly: false, maxTurns: 4, maxTurnChars: 300 });
    expect(any).toHaveLength(4);
    expect(any.map((turn) => turn.speaker)).toEqual(['Bob', 'Alice', 'Bob', 'Alice']);
    const named = selectPolicyEvidence(turns, question, speakers, { namedOnly: true, maxTurns: 2, maxTurnChars: 10 });
    expect(named).toHaveLength(2);
    expect(named.every((turn) => turn.speaker === 'Alice')).toBe(true);
    expect(named[0]!.text.length).toBeLessThanOrEqual(10);
    // Only the name is shared: after name stems are removed there is no overlap.
    expect(selectPolicyEvidence([{ speaker: 'Bob', text: 'Alice is here' }], 'Alice?', speakers, { namedOnly: false, maxTurns: 4, maxTurnChars: 300 })).toEqual([]);
    expect(selectWiderCheckEvidence(turns, question, speakers)).toHaveLength(4);
    expect(selectWiderRescueEvidence(turns, question, speakers)).toHaveLength(3);
    expect(selectWiderRescueEvidence(turns, question, speakers, { checkTurns: 1, rescueTurns: 1, turnChars: 5 })).toHaveLength(1);
  });

  it('builds and replays a probe record, with totals recomputed from items', () => {
    const items = [
      probeItem('q1', 'check', 'supported'),
      probeItem('q2', 'check', 'unsupported', 'peak'),
      probeItem('q2', 'rescue', 'supported'),
    ];
    const record = buildReadPolicyEvidenceProbeRecord(probeParts(items));
    expect(record.schema).toBe(READ_POLICY_EVIDENCE_PROBE_SCHEMA);
    expect(record.totals.calls).toBe(3);
    expect(record.totals.checkItems).toBe(2);
    expect(record.totals.rescueItems).toBe(1);
    expect(record.totals.supported).toBe(2);
    expect(record.totals.unsupported).toBe(1);
    expect(record.totals.unparsed).toBe(0);
    expect(record.totals.promptTokens).toBe(300000);
    expect(record.totals.cny).toBe(Math.round(record.totals.usd * 7.2 * 10000) / 10000);
    expect(record.verdicts).toEqual({ ceilingRespected: true, planComplete: true, promptsHashed: true, labelsParsed: true });
    expect(record.dispatchedRows).toBe(2);
    expect(readPolicyEvidenceProbeLines(record)).toHaveLength(3);
    expect(readPolicyEvidenceProbeTotals(items).usd).toBeGreaterThan(0);
    const unparsed = buildReadPolicyEvidenceProbeRecord(probeParts([probeItem('q3', 'check', 'unparsed')], { planned: 1 }));
    expect(unparsed.verdicts.labelsParsed).toBe(false);
    const missing = buildReadPolicyEvidenceProbeRecord(
      probeParts([{ ...probeItem('q4', 'check', 'supported'), promptSha256: 'bad', promptChars: 0 }], { planned: 1 }),
    );
    expect(missing.verdicts.promptsHashed).toBe(false);
    const stopped = buildReadPolicyEvidenceProbeRecord(
      probeParts([probeItem('q5', 'check', 'unsupported')], { planned: 1, stop: 'call-ceiling' }),
    );
    expect(stopped.verdicts.planComplete).toBe(false);
    const overCeiling = buildReadPolicyEvidenceProbeRecord(
      probeParts([probeItem('q6', 'check', 'supported')], { planned: 1, ceiling: { calls: 1, cny: 0.0001 } }),
    );
    expect(overCeiling.verdicts.ceilingRespected).toBe(false);
  });

  it('rejects malformed probe parts', () => {
    const items = [probeItem('q1', 'check', 'supported')];
    const cases: [string, Parameters<typeof buildReadPolicyEvidenceProbeRecord>[0]][] = [
      ['source', probeParts(items, { source: { path: 'x', sha256: 'bad' } })],
      ['parent', probeParts(items, { parent: { path: 'x', sha256: 'bad', rows: 1 } })],
      ['fixture', probeParts(items, { fixture: { path: 'x', sha256: 'bad', tasks: 1 } })],
      ['parent-rows', probeParts(items, { parent: { path: 'x', sha256: 'e'.repeat(64), rows: 0 } })],
      ['ceiling-calls', probeParts(items, { ceiling: { calls: 0, cny: 1 } })],
      ['ceiling-cny', probeParts(items, { ceiling: { calls: 1, cny: 0 } })],
      ['planned', probeParts(items, { planned: 0 })],
      ['item-id', probeParts([{ ...probeItem('q1', 'check', 'supported'), id: '' }])],
      ['item-stage', probeParts([{ ...probeItem('q1', 'check', 'supported'), stage: 'other' as 'check' }])],
      ['item-label', probeParts([{ ...probeItem('q1', 'check', 'supported'), label: 'other' as ReadPolicyEvidenceLabel }])],
      ['duplicate', probeParts([probeItem('q1', 'check', 'supported'), probeItem('q1', 'check', 'supported')])],
      ['rescue-no-check', probeParts([probeItem('q1', 'rescue', 'supported')])],
      ['rescue-supported', probeParts([probeItem('q1', 'check', 'supported'), probeItem('q1', 'rescue', 'supported')])],
      ['missing-rescue', probeParts([probeItem('q1', 'check', 'unsupported')], { planned: 1 })],
      ['config', probeParts(items, { config: { ...READ_POLICY_EVIDENCE_PROBE_CONFIG, probeRows: 5 } })],
      ['config-null', probeParts(items, { config: null as unknown as typeof READ_POLICY_EVIDENCE_PROBE_CONFIG })],
      ['config-lane', probeParts(items, { config: { ...READ_POLICY_EVIDENCE_PROBE_CONFIG, lane: 'other' as 'locomo10' } })],
      ['config-arm', probeParts(items, { config: { ...READ_POLICY_EVIDENCE_PROBE_CONFIG, arm: '' } })],
      ['config-policy', probeParts(items, { config: { ...READ_POLICY_EVIDENCE_PROBE_CONFIG, readPolicy: 'none' as 'premise-rescue' } })],
    ];
    for (const [name, parts] of cases) {
      expect(() => buildReadPolicyEvidenceProbeRecord(parts), name).toThrow(RangeError);
    }
  });

  it('prices the staged and wider policies on the 667 flagged rows', () => {
    const hold = gateInput(makeRows('hold'));
    const holdRecord = buildReadPolicyEvidenceGate(hold, hold.source.sha256);
    expect(holdRecord.schema).toBe(READ_POLICY_EVIDENCE_SCHEMA);
    expect(holdRecord.metric).toBe(READ_POLICY_EVIDENCE_METRIC);
    expect(holdRecord.readings.n).toBe(667);
    expect(holdRecord.readings.reprobed).toBe(434);
    expect(holdRecord.readings.stagedFinalCorrect).toBe(1195);
    expect(holdRecord.readings.finalCorrect).toBe(1195);
    expect(holdRecord.readings.losses).toBe(87);
    expect(holdRecord.readings.gains).toBe(251);
    expect(holdRecord.readings.decision).toBe('hold');
    expect(holdRecord.readings.criteria.beatsStaged).toBe(false);
    expect(holdRecord.readings.pairedVsStaged).toEqual({
      bothCorrect: 1195,
      newOnly: 0,
      stagedOnly: 0,
      bothWrong: 427,
      mcnemarP: 1,
    });
    expect(holdRecord.readings.pairedVsBase).toEqual({
      bothCorrect: 944,
      newOnly: 251,
      stagedOnly: 87,
      bothWrong: 704,
      mcnemarP: holdRecord.readings.pairedVsBase.mcnemarP,
    });
    expect(holdRecord.readings.categories).toHaveLength(5);
    expect(holdRecord.readings.categories[0]).toMatchObject({ category: 1, n: 282, baseCorrect: 116, correct: 116, net: 0 });
    expect(holdRecord.readings.categories[4]).toMatchObject({ category: 5, n: 446, baseCorrect: 44, correct: 295, net: 251 });
    expect(holdRecord.readings.sotaGapPp).toBe(34.5288);
    expect(holdRecord.verdicts.replicationVerified).toBe(true);
    expect(readPolicyEvidenceGateLines(holdRecord)).toHaveLength(7);

    const precision = gateInput(makeRows('precision'));
    const precisionRecord = buildReadPolicyEvidenceGate(precision, precision.source.sha256);
    expect(precisionRecord.readings.finalCorrect).toBe(1205);
    expect(precisionRecord.readings.losses).toBe(77);
    expect(precisionRecord.readings.gains).toBe(251);
    expect(precisionRecord.readings.deltaVsStaged).toBe(10);
    expect(precisionRecord.readings.deltaVsStagedPp).toBe(0.5035);
    expect(precisionRecord.readings.pairedVsStaged).toEqual({
      bothCorrect: 1195,
      newOnly: 10,
      stagedOnly: 0,
      bothWrong: 417,
      mcnemarP: 0.001953125,
    });
    expect(precisionRecord.readings.criteria.beatsStaged).toBe(true);
    expect(precisionRecord.readings.criteria.lossesReduced).toBe(true);
    expect(precisionRecord.readings.criteria.lossesHalved).toBe(false);
    expect(precisionRecord.readings.criteria.perCategoryNetNonNegative).toBe(false);
    expect(precisionRecord.readings.decision).toBe('precision-candidate');
    expect(precisionRecord.readings.failedCriteria).toEqual(['lossesHalved', 'perCategoryNetNonNegative']);

    const promote = gateInput(makeRows('promote'));
    const promoteRecord = buildReadPolicyEvidenceGate(promote, promote.source.sha256);
    expect(promoteRecord.readings.finalCorrect).toBe(1282);
    expect(promoteRecord.readings.losses).toBe(0);
    expect(promoteRecord.readings.decision).toBe('promote');
    expect(promoteRecord.readings.failedCriteria).toEqual([]);
    expect(promoteRecord.readings.categories.every((entry) => entry.netNonNegative)).toBe(true);
    expect(readPolicyEvidenceGateLines(promoteRecord)).toHaveLength(7);

    const noLabels = gateInput(makeRows('nolabels'));
    const noLabelsRecord = buildReadPolicyEvidenceGate(noLabels, noLabels.source.sha256);
    expect(noLabelsRecord.readings.labelCount).toBe(0);
    expect(noLabelsRecord.readings.unparsedRate).toBe(0);
    expect(noLabelsRecord.readings.reprobed).toBe(0);
    expect(noLabelsRecord.verdicts.rowsAlignWithStaged).toBe(false);
    expect(noLabelsRecord.verdicts.reprobeMatchesAbstained).toBe(true);
    expect(noLabelsRecord.readings.decision).toBe('hold');
  });

  it('rejects every malformed gate input field', () => {
    const base = gateInput(makeRows('precision'));
    const cases: [string, (input: ReadPolicyEvidenceInput) => void][] = [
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
      ['row-unsupported-no-rescue', (input) => {
        const row = input.rows.find((entry) => entry.checkLabel === 'unsupported')!;
        (row as { rescueLabel: string | null }).rescueLabel = null;
      }],
      ['row-unsupported-outcome', (input) => {
        const row = input.rows.find((entry) => entry.checkLabel === 'unsupported')!;
        (row as { outcome: string }).outcome = 'released';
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
      expect(() => buildReadPolicyEvidenceGate(input, input.source.sha256), name).toThrow(RangeError);
    }
    expect(() => buildReadPolicyEvidenceGate(clone(base), 'c'.repeat(64))).toThrow(RangeError);
    const input = gateInput(makeRows('hold'));
    const record = buildReadPolicyEvidenceGate(input, input.source.sha256);
    expect(() => checkReadPolicyEvidenceGate(record, input, input.source.sha256)).not.toThrow();
    expect(() =>
      checkReadPolicyEvidenceGate({ ...record, schema: 'microglia.other/1' } as MemoryReadPolicyEvidenceRecord, input, input.source.sha256),
    ).toThrow('record schema mismatch');
    expect(() =>
      checkReadPolicyEvidenceGate({ ...record, readings: { ...record.readings, n: 666 } } as MemoryReadPolicyEvidenceRecord, input, input.source.sha256),
    ).toThrow('does not recompute');
    const custom = buildReadPolicyEvidenceGate({ ...clone(base), metric: 'custom/metric/1' }, base.source.sha256);
    expect(custom.metric).toBe('custom/metric/1');
  });

  it('accepts a supported rescue and prices a staged-only regression', () => {
    const rows = makeRows('hold');
    const rescued = rows.find((row) => row.recordedOutcome === 'abstained' && row.category === 4)!;
    (rescued as { checkLabel: ReadPolicyEvidenceLabel | null }).checkLabel = 'unsupported';
    (rescued as { rescueLabel: ReadPolicyEvidenceLabel | null }).rescueLabel = 'supported';
    (rescued as { outcome: string }).outcome = 'released';
    const regressed = rows.find((row) => row.recordedOutcome === 'abstained' && row.category === 5 && !row.baseCorrect)!;
    (regressed as { checkLabel: ReadPolicyEvidenceLabel | null }).checkLabel = 'supported';
    (regressed as { rescueLabel: ReadPolicyEvidenceLabel | null }).rescueLabel = null;
    (regressed as { outcome: string }).outcome = 'outside';
    const input = gateInput(rows);
    const record = buildReadPolicyEvidenceGate(input, input.source.sha256);
    expect(record.readings.losses).toBe(86);
    expect(record.readings.pairedVsStaged.stagedOnly).toBe(1);
    expect(record.readings.pairedVsStaged.newOnly).toBe(1);
    expect(readPolicyEvidenceGateLines(record).some((line) => line.includes('stagedOnly=1'))).toBe(true);
  });

  it('marks a re-probed row that was not abstained as a failed reprobe verdict', () => {
    const rows = makeRows('hold');
    const released = rows.find((row) => row.recordedOutcome === 'released')!;
    (released as { checkLabel: ReadPolicyEvidenceLabel | null }).checkLabel = 'supported';
    (released as { outcome: string }).outcome = 'outside';
    const input = gateInput(rows);
    const record = buildReadPolicyEvidenceGate(input, input.source.sha256);
    expect(record.readings.reprobed).toBe(435);
    expect(record.verdicts.reprobeMatchesAbstained).toBe(false);
    expect(record.verdicts.rowsAlignWithStaged).toBe(false);
    expect(record.verdicts.replicationVerified).toBe(false);
  });
});
