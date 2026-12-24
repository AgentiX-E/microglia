import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { billOf } from '../cost.js';
import {
  PREMISE_CHECK_CONFIG,
  PREMISE_CHECK_LABELS,
  PREMISE_CHECK_LIMITATIONS,
  PREMISE_CHECK_METRIC,
  PREMISE_CHECK_PROBE_SCHEMA,
  PREMISE_CHECK_SCHEMA,
  buildMemoryPremiseCheckGate,
  buildPremiseCheckPrompt,
  buildPremiseProbeRecord,
  checkMemoryPremiseCheckGate,
  memoryPremiseCheckLines,
  parsePremiseCheckLabel,
  premiseCheckEvidence,
  premiseCheckSha256,
  premiseCheckWorstCaseCny,
  premiseProbeTotals,
  validatePremiseCheckInput,
  type MemoryPremiseCheckRecord,
  type PremiseCheckInput,
  type PremiseCheckRow,
  type PremiseProbeItem,
} from '../memory-locomo-premise-check.js';

const SHA = 'a'.repeat(64);

type RowOverrides = Partial<PremiseCheckRow>;

function row(id: string, category: PremiseCheckRow['category'], overrides: RowOverrides = {}): PremiseCheckRow {
  return {
    id,
    category,
    adversarial: category === 5,
    correctBefore: true,
    subjectMismatch: true,
    label: 'supported',
    ...overrides,
  };
}

function gateRows(): readonly PremiseCheckRow[] {
  return [
    row('a', 5, { correctBefore: false, label: 'unsupported' }),
    row('b', 5, { correctBefore: false, label: 'supported' }),
    row('c', 5, { correctBefore: true, label: 'unsupported' }),
    row('d', 1, { correctBefore: true, label: 'unsupported' }),
    row('e', 4, { correctBefore: false, label: 'unparsed' }),
    row('f', 2, { correctBefore: true, label: 'supported' }),
  ];
}

function gateInput(overrides: Partial<PremiseCheckInput> = {}): PremiseCheckInput {
  return {
    schema: PREMISE_CHECK_SCHEMA,
    source: { path: 'eval/fixtures/memory-locomo-premise-check-gate.json', sha256: SHA },
    config: { ...PREMISE_CHECK_CONFIG },
    sources: [
      {
        arm: PREMISE_CHECK_CONFIG.arm,
        record: 'eval/results/poc-memory-lane-full-locomo-window-r392.json',
        recordSha256: SHA,
        probe: 'eval/results/poc-memory-locomo-premise-probe-r401.json',
        probeSha256: SHA,
        fixture: 'locomo-full.json',
        fixtureSha256: SHA,
        derivedBy: 'pnpm eval:memory-locomo-premise-check -- --derive',
      },
    ],
    probe: { calls: 12, promptTokens: 3000, cachedTokens: 100, completionTokens: 40, usd: 0.02, cny: 0.144 },
    rows: gateRows(),
    reference: ['reference'],
    notes: ['note'],
    ...overrides,
  };
}

function probeItem(id: string, overrides: Partial<PremiseProbeItem> = {}): PremiseProbeItem {
  return {
    id,
    promptSha256: SHA,
    promptChars: 100,
    reply: 'UNSUPPORTED',
    label: 'unsupported',
    usage: { promptTokens: 1000, cachedTokens: 0, completionTokens: 4 },
    band: 'off_peak',
    calls: 1,
    ...overrides,
  };
}

function probeParts(overrides: Partial<Parameters<typeof buildPremiseProbeRecord>[0]> = {}) {
  return {
    config: { ...PREMISE_CHECK_CONFIG },
    model: 'deepseek-flash',
    source: { path: 'eval/results/poc-memory-lane-full-locomo-window-r392.json', sha256: SHA },
    fixture: { path: 'locomo-full.json', sha256: SHA, tasks: 1986 },
    ceiling: { calls: 10, cny: 3 },
    planned: 2,
    stop: 'completed' as const,
    items: [probeItem('a'), probeItem('b', { reply: 'SUPPORTED', label: 'supported', band: 'peak' })],
    ...overrides,
  };
}

describe('memory-locomo-premise-check module', () => {
  it('declares schema, metric, config, labels and limitations', () => {
    expect(PREMISE_CHECK_SCHEMA).toBe('microglia.memory-locomo-premise-check/1');
    expect(PREMISE_CHECK_PROBE_SCHEMA).toBe('microglia.memory-locomo-premise-probe/1');
    expect(PREMISE_CHECK_METRIC).toBe('memory-locomo-premise-check@read-policy/1');
    expect(PREMISE_CHECK_LABELS).toEqual(['supported', 'unsupported', 'unparsed']);
    expect(PREMISE_CHECK_CONFIG).toMatchObject({ evidenceTurns: 2, maxTurnChars: 400, flaggedTasks: 667 });
    expect(PREMISE_CHECK_LIMITATIONS).toHaveLength(4);
    expect(premiseCheckSha256('bytes')).toBe(createHash('sha256').update('bytes').digest('hex'));
    expect(premiseCheckWorstCaseCny(1000, 'deepseek-flash')).toBeGreaterThan(0);
  });

  it('selects the top question-overlap turns, ignoring speaker names and truncating long text', () => {
    const rendered = [
      '- [D1:1 @ 1:00 pm on 8 May, 2023] Caroline: unrelated words here',
      '- [D1:2 @ 1:01 pm on 8 May, 2023] Melanie: I ran a charity race for mental health',
      '- [D1:3 @ 1:02 pm on 8 May, 2023] Caroline: the charity race raised money',
      '- [D1:4 @ 1:03 pm on 8 May, 2023] Melanie: charity race photos are online',
    ].join('\n');
    const evidence = premiseCheckEvidence(rendered, 'What did Caroline realize after her charity race?', [
      'Caroline',
      'Melanie',
    ]);
    expect(evidence).toHaveLength(2);
    expect(evidence[0]).toEqual({
      speaker: 'Melanie',
      text: 'I ran a charity race for mental health\n- ',
    });
    const truncated = premiseCheckEvidence(
      rendered,
      'What did Caroline realize after her charity race?',
      ['Caroline', 'Melanie'],
      { ...PREMISE_CHECK_CONFIG, evidenceTurns: 1, maxTurnChars: 8 },
    );
    expect(truncated).toEqual([{ speaker: 'Melanie', text: 'I ran a ' }]);
    expect(premiseCheckEvidence(rendered, 'Zebra?', ['Caroline', 'Melanie'])).toEqual([]);
  });

  it('builds the check prompt with turns and without turns', () => {
    const withTurns = buildPremiseCheckPrompt('What did Caroline do?', [
      { speaker: 'Melanie', text: 'I ran' },
    ]);
    expect(withTurns).toContain('1. Melanie: I ran');
    expect(withTurns).toContain('Question: What did Caroline do?');
    expect(withTurns).toContain('Reply with one word only');
    const withoutTurns = buildPremiseCheckPrompt('Who?', []);
    expect(withoutTurns).toContain('(no remembered turn shares a content word with the question)');
  });

  it('parses the one-word label without confusing SUPPORTED and UNSUPPORTED', () => {
    expect(parsePremiseCheckLabel('UNSUPPORTED')).toBe('unsupported');
    expect(parsePremiseCheckLabel('  unsupported because the other speaker did it')).toBe('unsupported');
    expect(parsePremiseCheckLabel('**UNSUPPORTED**')).toBe('unsupported');
    expect(parsePremiseCheckLabel('Supported.')).toBe('supported');
    expect(parsePremiseCheckLabel('SUPPORTED because the turn names her')).toBe('supported');
    expect(parsePremiseCheckLabel('maybe')).toBe('unparsed');
    expect(parsePremiseCheckLabel('')).toBe('unparsed');
  });

  it('aggregates totals and bills by band from item tokens alone', () => {
    const items = [
      probeItem('a', { band: 'off_peak', usage: { promptTokens: 1_000_000, cachedTokens: 0, completionTokens: 0 } }),
      probeItem('b', { band: 'peak', reply: 'SUPPORTED', label: 'supported', usage: { promptTokens: 1_000_000, cachedTokens: 0, completionTokens: 0 } }),
      probeItem('c', { reply: 'hmm', label: 'unparsed', calls: 2, usage: { promptTokens: 0, cachedTokens: 0, completionTokens: 0 } }),
    ];
    const totals = premiseProbeTotals(items);
    expect(totals.calls).toBe(4);
    expect(totals.promptTokens).toBe(2_000_000);
    expect(totals.supported).toBe(1);
    expect(totals.unsupported).toBe(1);
    expect(totals.unparsed).toBe(1);
    expect(totals.usd).toBe(0.45);
    expect(totals.cny).toBe(3.24);
    const empty = premiseProbeTotals([]);
    expect(empty.usd).toBe(0);
    expect(billOf({ peak: { promptTokens: 0, cachedTokens: 0, completionTokens: 0 }, off_peak: { promptTokens: 0, cachedTokens: 0, completionTokens: 0 } }).usd).toBe(0);
  });

  it('assembles a raw probe record and derives its verdicts', () => {
    const record = buildPremiseProbeRecord(probeParts());
    expect(record.schema).toBe(PREMISE_CHECK_PROBE_SCHEMA);
    expect(record.metric).toBe(PREMISE_CHECK_METRIC);
    expect(record.dispatched).toBe(2);
    expect(record.ceiling.cnyPerUsd).toBe(7.2);
    expect(record.verdicts).toEqual({
      ceilingRespected: true,
      planComplete: true,
      promptsHashed: true,
      labelsParsed: true,
    });
    const partial = buildPremiseProbeRecord(
      probeParts({
        planned: 3,
        ceiling: { calls: 1, cny: 0.0001 },
        stop: 'cost-ceiling',
        items: [probeItem('a', { reply: 'hmm', label: 'unparsed', promptSha256: 'bad', promptChars: 0 })],
      }),
    );
    expect(partial.verdicts).toEqual({
      ceilingRespected: false,
      planComplete: false,
      promptsHashed: false,
      labelsParsed: false,
    });
  });

  it('refuses malformed probe parts', () => {
    expect(() => buildPremiseProbeRecord(probeParts({ source: { path: 'x', sha256: 'bad' } }))).toThrow(/source.sha256/);
    expect(() => buildPremiseProbeRecord(probeParts({ fixture: { path: 'x', sha256: 'bad', tasks: 1 } }))).toThrow(/fixture.sha256/);
    expect(() => buildPremiseProbeRecord(probeParts({ ceiling: { calls: 0, cny: 3 } }))).toThrow(/ceiling.calls/);
    expect(() => buildPremiseProbeRecord(probeParts({ ceiling: { calls: 10, cny: 0 } }))).toThrow(/ceiling.cny/);
    expect(() => buildPremiseProbeRecord(probeParts({ planned: 0 }))).toThrow(/planned/);
    expect(() => buildPremiseProbeRecord(probeParts({ items: [probeItem('a'), probeItem('a')] }))).toThrow(/duplicate/);
    expect(() => buildPremiseProbeRecord(probeParts({ config: { ...PREMISE_CHECK_CONFIG, arm: '' } }))).toThrow(/config.arm/);
  });

  it('prices the attribution and LLM-check rules and scores the check', () => {
    const record = buildMemoryPremiseCheckGate(gateInput(), SHA);
    expect(record.metric).toBe(PREMISE_CHECK_METRIC);
    expect(record.config).toEqual(PREMISE_CHECK_CONFIG);
    expect(record.limitations).toEqual(PREMISE_CHECK_LIMITATIONS);
    expect(record.readings).toEqual({
      n: 6,
      flaggedShare: 0.003,
      adversarial: { n: 3, correctBefore: 1, supported: 1, unsupported: 2, unparsed: 0 },
      answerable: { n: 3, correctBefore: 2, supported: 1, unsupported: 1, unparsed: 1 },
      score: {
        truePositives: 2,
        falsePositives: 1,
        trueNegatives: 2,
        falseNegatives: 1,
        precision: 0.6667,
        recall: 0.6667,
        accuracy: 0.6667,
      },
      attributionRule: {
        name: 'attributionRule',
        flagged: 6,
        gained: 2,
        lost: 2,
        deltaCorrect: 0,
        deltaPp: 0,
        truePositives: 3,
        falsePositives: 3,
        precision: 0.5,
      },
      llmCheckRule: {
        name: 'llmCheckRule',
        flagged: 3,
        gained: 1,
        lost: 1,
        deltaCorrect: 0,
        deltaPp: 0,
        truePositives: 2,
        falsePositives: 1,
        precision: 0.6667,
      },
      betterBy: 0,
      flaggedCeilingPp: 0.1007,
      capturedShareOfCeiling: 0.5,
      probe: { calls: 12, promptTokens: 3000, cachedTokens: 100, completionTokens: 40, usd: 0.02, cny: 0.144 },
      probeCnyPerFlaggedRow: 0.024,
    });
    expect(record.verdicts).toEqual({
      everyRowLabelled: true,
      flaggedCountMatchesPremiseGate: false,
      unparsedBelowFivePercent: false,
      checkBeatsChance: true,
      checkPrecisionAboveAttribution: true,
      checkRecallAboveHalf: true,
      llmRulePositive: false,
      llmRuleBeatsAttribution: false,
      llmRuleDeltaBelowTenPoints: true,
      probeCostBelowThreeCny: true,
      replicationVerified: false,
    });
    const lines = memoryPremiseCheckLines(record);
    expect(lines).toHaveLength(8);
    expect(lines[0]).toContain('n=6 flaggedShare=0.0030 adversarial=3 answerable=3');
    expect(lines[2]).toContain('score precision=0.6667 recall=0.6667 accuracy=0.6667');
    expect(lines[4]).toContain('llmCheckRule flagged=3 gained=1 lost=1 deltaCorrect=0 deltaPp=0.0000 betterBy=0');
    expect(lines[7]).toContain('replicationVerified=false');
  });

  it('handles zero-denominator readings without hiding them', () => {
    const noAdversarial = buildMemoryPremiseCheckGate(
      gateInput({ rows: [row('x', 1, { label: 'unsupported' }), row('y', 2, { label: 'supported' })] }),
      SHA,
    );
    expect(noAdversarial.readings.score.precision).toBe(0);
    expect(noAdversarial.readings.score.recall).toBe(0);
    expect(noAdversarial.readings.flaggedCeilingPp).toBe(0);
    expect(noAdversarial.readings.capturedShareOfCeiling).toBe(0);
    expect(noAdversarial.verdicts.llmRulePositive).toBe(false);
    const noUnsupported = buildMemoryPremiseCheckGate(
      gateInput({ rows: [row('x', 5, { correctBefore: false, label: 'supported' })] }),
      SHA,
    );
    expect(noUnsupported.readings.llmCheckRule).toMatchObject({ flagged: 0, precision: 0, deltaCorrect: 0 });
  });

  it('validates inputs and recomputes byte for byte', () => {
    const record = buildMemoryPremiseCheckGate(gateInput(), SHA);
    expect(() => validatePremiseCheckInput(gateInput(), SHA)).not.toThrow();
    expect(() => checkMemoryPremiseCheckGate(record, gateInput(), SHA)).not.toThrow();
    expect(() => checkMemoryPremiseCheckGate({ ...record, metric: 'drifted' } as MemoryPremiseCheckRecord, gateInput(), SHA)).toThrow(/does not recompute/);
    expect(() => checkMemoryPremiseCheckGate(null as unknown as MemoryPremiseCheckRecord, gateInput(), SHA)).toThrow(/schema mismatch/);
    expect(() => validatePremiseCheckInput(gateInput({ source: { path: 'x', sha256: 'b'.repeat(64) } }), SHA)).toThrow(/source.sha256/);
    expect(() => validatePremiseCheckInput(gateInput({ schema: 'other' }), SHA)).toThrow(/schema must be/);
    expect(() => validatePremiseCheckInput(gateInput({ schema: 'microglia.memory-locomo-premise-check/1' }), SHA)).not.toThrow();
    const badConfig = { ...gateInput(), config: { ...PREMISE_CHECK_CONFIG, evidenceTurns: 9 } };
    expect(() => validatePremiseCheckInput(badConfig, SHA)).toThrow(/config does not match/);
    expect(() => validatePremiseCheckInput({ ...gateInput(), config: null as unknown as PremiseCheckInput['config'] }, SHA)).toThrow(/config must be/);
    expect(() =>
      validatePremiseCheckInput(
        { ...gateInput(), config: { ...PREMISE_CHECK_CONFIG, lane: 'other' as unknown as 'locomo10' } },
        SHA,
      ),
    ).toThrow(/config.lane/);
    expect(() => validatePremiseCheckInput(gateInput({ probe: { ...gateInput().probe, calls: -1 } }), SHA)).toThrow(/probe.calls/);
    expect(() => validatePremiseCheckInput(gateInput({ probe: { ...gateInput().probe, usd: -1 } }), SHA)).toThrow(/probe.usd/);
    expect(() => validatePremiseCheckInput(gateInput({ probe: null as unknown as PremiseCheckInput['probe'] }), SHA)).toThrow(/probe must be/);
    expect(() => validatePremiseCheckInput(gateInput({ reference: [1 as unknown as string] }), SHA)).toThrow(/reference/);
    expect(() => validatePremiseCheckInput(gateInput({ notes: 'no' as unknown as readonly string[] }), SHA)).toThrow(/notes/);
    expect(() => validatePremiseCheckInput(gateInput({ sources: [] }), SHA)).toThrow(/at least one source/);
    expect(() =>
      validatePremiseCheckInput(
        gateInput({ sources: [{ ...gateInput().sources[0]!, record: 4 as unknown as string }] }),
        SHA,
      ),
    ).toThrow(/source digest or path/);
    expect(() => validatePremiseCheckInput(gateInput({ rows: [] }), SHA)).toThrow(/non-empty/);
    expect(() => validatePremiseCheckInput(gateInput({ rows: [null as unknown as PremiseCheckRow] }), SHA)).toThrow(/row must be/);
    const badRow = (patch: Record<string, unknown>) =>
      ({ ...gateRows()[0]!, ...patch }) as unknown as PremiseCheckRow;
    expect(() => validatePremiseCheckInput(gateInput({ rows: [badRow({ id: '' })] }), SHA)).toThrow(/row.id/);
    expect(() => validatePremiseCheckInput(gateInput({ rows: [badRow({ category: 9 })] }), SHA)).toThrow(/category 1..5/);
    expect(() => validatePremiseCheckInput(gateInput({ rows: [badRow({ adversarial: 'yes' })] }), SHA)).toThrow(/adversarial/);
    expect(() => validatePremiseCheckInput(gateInput({ rows: [badRow({ correctBefore: 1 })] }), SHA)).toThrow(/correctBefore/);
    expect(() => validatePremiseCheckInput(gateInput({ rows: [badRow({ subjectMismatch: 0 })] }), SHA)).toThrow(/subjectMismatch/);
    expect(() => validatePremiseCheckInput(gateInput({ rows: [badRow({ label: 'maybe' })] }), SHA)).toThrow(/label/);
    const first = gateRows()[0]!;
    expect(() => validatePremiseCheckInput(gateInput({ rows: [first, first] }), SHA)).toThrow(/duplicate row/);
  });

  it('marks a row without subject attribution as unlabelled in the verdict', () => {
    const record = buildMemoryPremiseCheckGate(
      gateInput({ rows: [row('a', 5, { subjectMismatch: false })] }),
      SHA,
    );
    expect(record.verdicts.everyRowLabelled).toBe(false);
  });
});
