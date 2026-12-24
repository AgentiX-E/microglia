import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  PREMISE_RESCUE_CONFIG,
  PREMISE_RESCUE_LIMITATIONS,
  PREMISE_RESCUE_METRIC,
  PREMISE_RESCUE_PROBE_SCHEMA,
  PREMISE_RESCUE_SCHEMA,
  buildMemoryPremiseRescueGate,
  buildPremiseRescuePrompt,
  buildPremiseRescueProbeRecord,
  checkMemoryPremiseRescueGate,
  memoryPremiseRescueLines,
  parsePremiseCheckLabel,
  premiseRescueSha256,
  premiseRescueWorstCaseCny,
  rescueEvidence,
  rescueNamedSpeakers,
  validatePremiseRescueInput,
  type MemoryPremiseRescueRecord,
  type PremiseRescueInput,
  type PremiseRescueRow,
} from '../memory-locomo-premise-rescue.js';
import type { PremiseProbeItem } from '../memory-locomo-premise-check.js';

const SHA = 'a'.repeat(64);

type RowOverrides = Partial<PremiseRescueRow>;

function row(id: string, category: PremiseRescueRow['category'], overrides: RowOverrides = {}): PremiseRescueRow {
  return { id, category, adversarial: category === 5, correctBefore: true, label: 'supported', ...overrides };
}

function gateRows(): readonly PremiseRescueRow[] {
  return [
    row('a', 5, { correctBefore: false, label: 'supported' }),
    row('b', 5, { correctBefore: false, label: 'unsupported' }),
    row('c', 5, { correctBefore: true, label: 'unparsed' }),
    row('d', 1, { correctBefore: true, label: 'supported' }),
    row('e', 4, { correctBefore: true, label: 'unsupported' }),
    row('f', 2, { correctBefore: false, label: 'supported' }),
  ];
}

function gateInput(overrides: Partial<PremiseRescueInput> = {}): PremiseRescueInput {
  return {
    schema: PREMISE_RESCUE_SCHEMA,
    source: { path: 'eval/fixtures/memory-locomo-premise-rescue-gate.json', sha256: SHA },
    config: { ...PREMISE_RESCUE_CONFIG },
    sources: [
      {
        arm: PREMISE_RESCUE_CONFIG.arm,
        record: 'eval/results/poc-memory-lane-full-locomo-window-r392.json',
        recordSha256: SHA,
        parentCheckRecord: 'eval/results/poc-memory-locomo-premise-check-r401.json',
        parentCheckRecordSha256: SHA,
        parentFixture: 'eval/fixtures/memory-locomo-premise-check-gate.json',
        parentFixtureSha256: SHA,
        probe: 'eval/results/poc-memory-locomo-premise-rescue-probe-r404.json',
        probeSha256: SHA,
        fixture: 'locomo-full.json',
        fixtureSha256: SHA,
        derivedBy: 'pnpm eval:memory-locomo-premise-rescue -- --derive',
      },
    ],
    probe: { calls: 6, promptTokens: 3000, cachedTokens: 100, completionTokens: 40, usd: 0.02, cny: 0.144 },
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
    reply: 'SUPPORTED',
    label: 'supported',
    usage: { promptTokens: 1000, cachedTokens: 0, completionTokens: 4 },
    band: 'off_peak',
    calls: 1,
    ...overrides,
  };
}

function probeParts(overrides: Partial<Parameters<typeof buildPremiseRescueProbeRecord>[0]> = {}) {
  return {
    config: { ...PREMISE_RESCUE_CONFIG },
    model: 'deepseek-flash',
    source: { path: 'eval/results/poc-memory-lane-full-locomo-window-r392.json', sha256: SHA },
    parent: { path: 'eval/fixtures/memory-locomo-premise-check-gate.json', sha256: SHA, rows: 667 },
    fixture: { path: 'locomo-full.json', sha256: SHA, tasks: 1986 },
    ceiling: { calls: 10, cny: 2 },
    planned: 2,
    stop: 'completed' as const,
    items: [probeItem('a'), probeItem('b', { reply: 'UNSUPPORTED', label: 'unsupported', band: 'peak' })],
    ...overrides,
  };
}

describe('memory-locomo-premise-rescue module', () => {
  it('declares schema, metric, config and limitations', () => {
    expect(PREMISE_RESCUE_SCHEMA).toBe('microglia.memory-locomo-premise-rescue/1');
    expect(PREMISE_RESCUE_PROBE_SCHEMA).toBe('microglia.memory-locomo-premise-rescue-probe/1');
    expect(PREMISE_RESCUE_METRIC).toBe('memory-locomo-premise-rescue@read-policy/1');
    expect(PREMISE_RESCUE_CONFIG).toMatchObject({ evidenceTurns: 2, maxTurnChars: 400, rescueTasks: 575 });
    expect(PREMISE_RESCUE_LIMITATIONS).toHaveLength(4);
    expect(premiseRescueSha256('bytes')).toBe(createHash('sha256').update('bytes').digest('hex'));
    expect(premiseRescueWorstCaseCny(1000, 'deepseek-flash')).toBeGreaterThan(0);
    expect(parsePremiseCheckLabel('UNSUPPORTED')).toBe('unsupported');
  });

  it('selects only turns spoken by the named participant, ranked and truncated', () => {
    expect(rescueNamedSpeakers('What did caroline realize after her charity race?', ['Caroline', 'Melanie'])).toEqual([
      'Caroline',
    ]);
    expect(rescueNamedSpeakers('Who was there?', ['Caroline', 'Melanie'])).toEqual([]);
    const rendered = [
      '- [D1:1 @ 1:00 pm on 8 May, 2023] Melanie: charity race mental health',
      '- [D1:2 @ 1:01 pm on 8 May, 2023] Caroline: the charity race was fun',
      '- [D1:3 @ 1:02 pm on 8 May, 2023] Caroline: I say my charity race raised money for mental health',
      '- [D1:4 @ 1:03 pm on 8 May, 2023] Caroline: unrelated words here',
      '- [D1:5 @ 1:04 pm on 8 May, 2023] Caroline: charity race day',
    ].join('\n');
    const evidence = rescueEvidence(rendered, 'What did Caroline say about her charity race?', [
      'Caroline',
      'Melanie',
    ]);
    expect(evidence).toHaveLength(2);
    expect(evidence[0]?.text).toContain('raised money');
    expect(evidence.every((turn) => turn.speaker === 'Caroline')).toBe(true);
    const truncated = rescueEvidence(
      rendered,
      'What did Caroline say about her charity race?',
      ['Caroline', 'Melanie'],
      { ...PREMISE_RESCUE_CONFIG, evidenceTurns: 1, maxTurnChars: 8 },
    );
    expect(truncated).toEqual([{ speaker: 'Caroline', text: 'I say my' }]);
    expect(rescueEvidence(rendered, 'Who was there?', ['Caroline', 'Melanie'])).toEqual([]);
  });

  it('builds the rescue prompt with and without named evidence', () => {
    const withTurns = buildPremiseRescuePrompt('What did Caroline do?', [{ speaker: 'Caroline', text: 'I ran' }], [
      'Caroline',
      'Melanie',
    ]);
    expect(withTurns).toContain('spoken by Caroline');
    expect(withTurns).toContain('1. Caroline: I ran');
    expect(withTurns).toContain('Question: What did Caroline do?');
    expect(withTurns).toContain('Reply with one word only: SUPPORTED or UNSUPPORTED.');
    const empty = buildPremiseRescuePrompt('What did Caroline do?', [], ['Caroline', 'Melanie']);
    expect(empty).toContain('(no turn spoken by the named participant shares a content word with the question)');
    const unnamed = buildPremiseRescuePrompt('Who was there?', [], ['Caroline', 'Melanie']);
    expect(unnamed).toContain('spoken by the participant named in the question');
  });

  it('assembles a rescue probe record and derives its verdicts', () => {
    const record = buildPremiseRescueProbeRecord(probeParts());
    expect(record.schema).toBe(PREMISE_RESCUE_PROBE_SCHEMA);
    expect(record.metric).toBe(PREMISE_RESCUE_METRIC);
    expect(record.dispatched).toBe(2);
    expect(record.ceiling.cnyPerUsd).toBe(7.2);
    expect(record.parent).toEqual({
      path: 'eval/fixtures/memory-locomo-premise-check-gate.json',
      sha256: SHA,
      rows: 667,
    });
    expect(record.verdicts).toEqual({
      ceilingRespected: true,
      planComplete: true,
      promptsHashed: true,
      labelsParsed: true,
    });
    const partial = buildPremiseRescueProbeRecord(
      probeParts({
        planned: 3,
        ceiling: { calls: 1, cny: 0.0001 },
        stop: 'call-ceiling',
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
    expect(() => buildPremiseRescueProbeRecord(probeParts({ source: { path: 'x', sha256: 'bad' } }))).toThrow(
      /source.sha256/,
    );
    expect(() =>
      buildPremiseRescueProbeRecord(probeParts({ parent: { path: 'x', sha256: 'bad', rows: 1 } })),
    ).toThrow(/parent.sha256/);
    expect(() => buildPremiseRescueProbeRecord(probeParts({ fixture: { path: 'x', sha256: 'bad', tasks: 1 } }))).toThrow(
      /fixture.sha256/,
    );
    expect(() =>
      buildPremiseRescueProbeRecord(probeParts({ parent: { path: 'x', sha256: SHA, rows: 0 } })),
    ).toThrow(/parent.rows/);
    expect(() => buildPremiseRescueProbeRecord(probeParts({ ceiling: { calls: 0, cny: 3 } }))).toThrow(/ceiling.calls/);
    expect(() => buildPremiseRescueProbeRecord(probeParts({ ceiling: { calls: 10, cny: 0 } }))).toThrow(/ceiling.cny/);
    expect(() => buildPremiseRescueProbeRecord(probeParts({ planned: 0 }))).toThrow(/planned/);
    expect(() => buildPremiseRescueProbeRecord(probeParts({ items: [probeItem('a'), probeItem('a')] }))).toThrow(
      /duplicate/,
    );
    expect(() => buildPremiseRescueProbeRecord(probeParts({ config: { ...PREMISE_RESCUE_CONFIG, arm: '' } }))).toThrow(
      /config.arm/,
    );
  });

  it('prices the parent and rescue rules on the same scale', () => {
    const record = buildMemoryPremiseRescueGate(gateInput(), SHA);
    expect(record.metric).toBe(PREMISE_RESCUE_METRIC);
    expect(record.config).toEqual(PREMISE_RESCUE_CONFIG);
    expect(record.limitations).toEqual(PREMISE_RESCUE_LIMITATIONS);
    expect(record.readings).toEqual({
      n: 6,
      flaggedShare: 0.003,
      adversarial: { n: 3, correctBefore: 1, supported: 1, unsupported: 1, unparsed: 1 },
      answerable: { n: 3, correctBefore: 2, supported: 2, unsupported: 1, unparsed: 0 },
      parentRule: {
        name: 'parentCheckRule',
        flagged: 6,
        gained: 2,
        lost: 2,
        deltaCorrect: 0,
        deltaPp: 0,
        truePositives: 3,
        falsePositives: 3,
        precision: 0.5,
      },
      rescueRule: {
        name: 'rescueRule',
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
      rescued: {
        n: 3,
        adversarial: 1,
        answerable: 2,
        answerableCorrect: 1,
        adversarialWrongBefore: 1,
        netGainVsParent: 0,
      },
      answerableRescueShare: 0.6667,
      adversarialAbstainShare: 0.6667,
      splitCorrectAfterRescue: 1047,
      probe: { calls: 6, promptTokens: 3000, cachedTokens: 100, completionTokens: 40, usd: 0.02, cny: 0.144 },
      probeCnyPerRescueRow: 0.024,
    });
    expect(record.verdicts).toEqual({
      everyRowLabelled: true,
      rescueCountMatchesParent: false,
      unparsedBelowFivePercent: false,
      parentRuleMatchesR401: false,
      rescueRulePositive: false,
      rescueRuleBeatsParent: false,
      answerableRescueShareAboveQuarter: true,
      adversarialAbstainShareAboveFourFifths: false,
      rescueDeltaBelowTenPoints: true,
      probeCostBelowTwoCny: true,
      replicationVerified: false,
    });
    const lines = memoryPremiseRescueLines(record);
    expect(lines).toHaveLength(8);
    expect(lines[0]).toContain('n=6 flaggedShare=0.0030 adversarial=3 answerable=3');
    expect(lines[3]).toContain('rescueRule flagged=3 gained=1 lost=1 deltaCorrect=0 deltaPp=0.0000 precision=0.6667 betterBy=0');
    expect(lines[4]).toContain('rescued n=3 adversarial=1 answerable=2');
    expect(lines[7]).toContain('replicationVerified=false');
  });

  it('handles empty strata and zero-denominator shares', () => {
    const onlyAdversarial = buildMemoryPremiseRescueGate(
      gateInput({ rows: [row('a', 5, { correctBefore: false, label: 'supported' }), row('b', 5, { correctBefore: false, label: 'unsupported' })] }),
      SHA,
    );
    expect(onlyAdversarial.readings.answerableRescueShare).toBe(0);
    expect(onlyAdversarial.readings.adversarialAbstainShare).toBe(0.5);
    const onlyAnswerable = buildMemoryPremiseRescueGate(
      gateInput({ rows: [row('d', 1, { label: 'supported' }), row('e', 4, { label: 'unsupported' })] }),
      SHA,
    );
    expect(onlyAnswerable.readings.adversarialAbstainShare).toBe(0);
    expect(onlyAnswerable.readings.answerableRescueShare).toBe(0.5);
    const noAbstain = buildMemoryPremiseRescueGate(
      gateInput({ rows: [row('d', 1, { label: 'supported' })] }),
      SHA,
    );
    expect(noAbstain.readings.rescueRule).toMatchObject({ flagged: 0, precision: 0, deltaCorrect: 0 });
  });

  it('validates inputs and recomputes byte for byte', () => {
    const record = buildMemoryPremiseRescueGate(gateInput(), SHA);
    expect(() => validatePremiseRescueInput(gateInput(), SHA)).not.toThrow();
    expect(() => checkMemoryPremiseRescueGate(record, gateInput(), SHA)).not.toThrow();
    expect(() =>
      checkMemoryPremiseRescueGate({ ...record, metric: 'drifted' } as MemoryPremiseRescueRecord, gateInput(), SHA),
    ).toThrow(/does not recompute/);
    expect(() => checkMemoryPremiseRescueGate(null as unknown as MemoryPremiseRescueRecord, gateInput(), SHA)).toThrow(
      /schema mismatch/,
    );
    expect(() => validatePremiseRescueInput(gateInput({ source: { path: 'x', sha256: 'b'.repeat(64) } }), SHA)).toThrow(
      /source.sha256/,
    );
    expect(() => validatePremiseRescueInput(gateInput({ schema: 'other' }), SHA)).toThrow(/schema must be/);
    const badConfig = { ...gateInput(), config: { ...PREMISE_RESCUE_CONFIG, evidenceTurns: 9 } };
    expect(() => validatePremiseRescueInput(badConfig, SHA)).toThrow(/config does not match/);
    expect(() => validatePremiseRescueInput(gateInput({ config: null as unknown as PremiseRescueInput['config'] }), SHA)).toThrow(
      /config must be/,
    );
    expect(() =>
      validatePremiseRescueInput(
        { ...gateInput(), config: { ...PREMISE_RESCUE_CONFIG, lane: 'other' as unknown as 'locomo10' } },
        SHA,
      ),
    ).toThrow(/config.lane/);
    expect(() => validatePremiseRescueInput(gateInput({ probe: { ...gateInput().probe, calls: -1 } }), SHA)).toThrow(
      /probe.calls/,
    );
    expect(() => validatePremiseRescueInput(gateInput({ probe: { ...gateInput().probe, usd: -1 } }), SHA)).toThrow(
      /probe.usd/,
    );
    expect(() => validatePremiseRescueInput(gateInput({ probe: null as unknown as PremiseRescueInput['probe'] }), SHA)).toThrow(
      /probe must be/,
    );
    expect(() => validatePremiseRescueInput(gateInput({ reference: [1 as unknown as string] }), SHA)).toThrow(/reference/);
    expect(() => validatePremiseRescueInput(gateInput({ notes: 'no' as unknown as readonly string[] }), SHA)).toThrow(/notes/);
    expect(() => validatePremiseRescueInput(gateInput({ sources: [] }), SHA)).toThrow(/at least one source/);
    expect(() =>
      validatePremiseRescueInput(
        gateInput({ sources: [{ ...gateInput().sources[0]!, record: 4 as unknown as string }] }),
        SHA,
      ),
    ).toThrow(/source digest or path/);
    expect(() => validatePremiseRescueInput(gateInput({ rows: [] }), SHA)).toThrow(/non-empty/);
    expect(() => validatePremiseRescueInput(gateInput({ rows: [null as unknown as PremiseRescueRow] }), SHA)).toThrow(
      /row must be/,
    );
    const badRow = (patch: Record<string, unknown>) => ({ ...gateRows()[0]!, ...patch }) as unknown as PremiseRescueRow;
    expect(() => validatePremiseRescueInput(gateInput({ rows: [badRow({ id: '' })] }), SHA)).toThrow(/row.id/);
    expect(() => validatePremiseRescueInput(gateInput({ rows: [badRow({ category: 9 })] }), SHA)).toThrow(/category 1..5/);
    expect(() => validatePremiseRescueInput(gateInput({ rows: [badRow({ adversarial: 'yes' })] }), SHA)).toThrow(
      /adversarial/,
    );
    expect(() => validatePremiseRescueInput(gateInput({ rows: [badRow({ correctBefore: 1 })] }), SHA)).toThrow(
      /correctBefore/,
    );
    expect(() => validatePremiseRescueInput(gateInput({ rows: [badRow({ label: 'maybe' })] }), SHA)).toThrow(/label/);
    const first = gateRows()[0]!;
    expect(() => validatePremiseRescueInput(gateInput({ rows: [first, first] }), SHA)).toThrow(/duplicate row/);
  });

  it('marks a row whose adversarial flag disagrees with category 5 as unlabelled', () => {
    const record = buildMemoryPremiseRescueGate(
      gateInput({ rows: [row('a', 5, { adversarial: false })] }),
      SHA,
    );
    expect(record.verdicts.everyRowLabelled).toBe(false);
  });
});
