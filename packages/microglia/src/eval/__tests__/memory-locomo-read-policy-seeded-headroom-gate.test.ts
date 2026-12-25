import { describe, expect, it } from 'vitest';
import {
  READ_POLICY_SEEDED_ABSTENTION,
  READ_POLICY_SEEDED_CONFIG,
  READ_POLICY_SEEDED_HEADROOM_METRIC,
  READ_POLICY_SEEDED_HEADROOM_SCHEMA,
  READ_POLICY_SEEDED_LIMITATIONS,
  READ_POLICY_SEEDED_LIMITS,
  buildAttributionRescuePrompt,
  buildReadPolicySeededHeadroomGate,
  checkReadPolicySeededHeadroomGate,
  readPolicySeededHeadroomGateLines,
  readPolicySeededHeadroomSha256,
  selectSeededCheckEvidence,
  selectSeededEvidence,
  selectSeededRescueEvidence,
  type ReadPolicySeededCategory,
  type ReadPolicySeededHeadroomConfig,
  type ReadPolicySeededInput,
  type ReadPolicySeededProbe,
  type ReadPolicySeededRow,
} from '../memory-locomo-read-policy-seeded-headroom-gate.js';

function positiveRows(): ReadPolicySeededRow[] {
  const rows: ReadPolicySeededRow[] = [];
  const push = (
    count: number,
    category: ReadPolicySeededCategory,
    adversarial: boolean,
    baseCorrect: boolean,
    flags: Partial<ReadPolicySeededRow>,
  ): void => {
    for (let i = 0; i < count; i += 1) {
      rows.push({
        id: `row-${String(rows.length)}`,
        category,
        adversarial,
        baseCorrect,
        inPack: true,
        currentCheck: false,
        currentRescue: false,
        seededCheck: false,
        seededRescue: false,
        checkPromptChars: 1200,
        rescuePromptChars: 1100,
        ...flags,
      });
    }
  };
  // 87 loss candidates: 85 in pack, current 9/27, seeded 67/71.
  for (let i = 0; i < 87; i += 1) {
    rows.push({
      id: `loss-${String(i)}`,
      category: 4,
      adversarial: false,
      baseCorrect: true,
      inPack: i < 85,
      currentCheck: i < 9,
      currentRescue: i < 27,
      seededCheck: i < 67,
      seededRescue: i < 71,
      checkPromptChars: 1300,
      rescuePromptChars: 1250,
    });
  }
  // 251 gain candidates: 243 in pack, current check 179, seeded check 217.
  for (let i = 0; i < 251; i += 1) {
    rows.push({
      id: `gain-${String(i)}`,
      category: 5,
      adversarial: true,
      baseCorrect: false,
      inPack: i < 243,
      currentCheck: i < 179,
      currentRescue: i < 14,
      seededCheck: i < 217,
      seededRescue: i < 21,
      checkPromptChars: 1250,
      rescuePromptChars: 1200,
    });
  }
  push(72, 2, false, false, { inPack: false });
  push(24, 5, true, true, { inPack: false });
  return rows;
}

function positiveInput(rows: ReadPolicySeededRow[] = positiveRows()): ReadPolicySeededInput {
  return {
    schema: READ_POLICY_SEEDED_HEADROOM_SCHEMA,
    source: { path: 'fixture.json', sha256: 'b'.repeat(64) },
    config: { ...READ_POLICY_SEEDED_CONFIG },
    sources: [
      {
        record: 'eval/results/record.json',
        recordSha256: 'c'.repeat(64),
        fixture: 'eval/fixtures/previous.json',
        fixtureSha256: 'd'.repeat(64),
        derivedBy: 'pnpm derive',
      },
    ],
    probe: {
      rows: 434,
      maxCalls: 868,
      checkPromptChars: 562263,
      rescuePromptChars: 526618,
      maxCheckPromptChars: 1728,
      maxRescuePromptChars: 1675,
      worstCaseCny: 2.5924,
      ceilingCalls: 900,
      ceilingCny: 3,
      expectedCnyLow: 0.3,
      expectedCnyHigh: 0.7,
    },
    rows,
    reference: ['reference'],
    notes: ['note'],
  };
}

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

describe('R423 answer-seeded evidence headroom gate', () => {
  it('declares the registered schema, metric, limits and limitations', () => {
    expect(READ_POLICY_SEEDED_HEADROOM_SCHEMA).toBe(
      'microglia.memory-locomo-read-policy-seeded-headroom/1',
    );
    expect(READ_POLICY_SEEDED_HEADROOM_METRIC).toBe('memory-locomo-read-policy@answer-seeded-headroom/1');
    expect(READ_POLICY_SEEDED_LIMITS).toEqual({
      checkTurns: 4,
      rescueTurns: 4,
      turnChars: 300,
      questionWeight: 1,
      answerWeight: 2,
    });
    expect(READ_POLICY_SEEDED_CONFIG).toMatchObject({
      probeRows: 434,
      probeMaxCalls: 868,
      probeCeilingCalls: 900,
      probeCeilingCny: 3,
      lossesReductionTarget: 50,
      lossesHalvedTarget: 30,
    });
    expect(READ_POLICY_SEEDED_LIMITATIONS).toHaveLength(4);
    expect(READ_POLICY_SEEDED_ABSTENTION.test('Not mentioned')).toBe(true);
    expect(readPolicySeededHeadroomSha256('microglia')).toMatch(/^[0-9a-f]{64}$/);
  });

  it('ranks turns by question and answer stems with registered weights and limits', () => {
    const turns = [
      { speaker: 'Alice', text: 'I went to the market yesterday.' },
      { speaker: 'Bob', text: 'I am doing kickboxing twice a week.' },
      { speaker: 'Alice', text: 'Bob, what martial arts have you done?' },
      { speaker: 'Bob', text: 'Martial arts is fun and kickboxing is my favourite.' },
    ];
    const speakers = ['Alice', 'Bob'];
    const question = 'What martial arts has Bob done?';
    const seeded = selectSeededCheckEvidence(turns, question, 'Kickboxing', speakers);
    expect(seeded.map((turn) => turn.speaker)).toEqual(['Bob', 'Alice', 'Bob']);
    expect(seeded[0]!.text).toContain('kickboxing is my favourite');
    const rescue = selectSeededRescueEvidence(turns, question, 'Kickboxing', speakers);
    expect(rescue.every((turn) => turn.speaker === 'Bob')).toBe(true);
    expect(rescue).toHaveLength(2);
    // An abstention-like base answer contributes no answer stems.
    const withoutAnswer = selectSeededEvidence(turns, question, 'Not mentioned', speakers, {
      namedOnly: false,
      ...READ_POLICY_SEEDED_LIMITS,
    });
    expect(withoutAnswer).toHaveLength(2);
    expect(withoutAnswer[0]!.speaker).toBe('Alice');
    // Limits truncate both turns and characters.
    const truncated = selectSeededEvidence(turns, question, 'Kickboxing', speakers, {
      namedOnly: false,
      checkTurns: 1,
      rescueTurns: 1,
      turnChars: 10,
      questionWeight: 1,
      answerWeight: 2,
    });
    expect(truncated).toEqual([{ speaker: 'Bob', text: 'Martial ar' }]);
    // Equal scores keep document order.
    const tie = selectSeededCheckEvidence(
      [
        { speaker: 'Alice', text: 'Kickboxing is great.' },
        { speaker: 'Bob', text: 'Kickboxing is fun.' },
      ],
      'What sport?',
      'Kickboxing',
      ['Alice', 'Bob'],
    );
    expect(tie.map((turn) => turn.speaker)).toEqual(['Alice', 'Bob']);
  });

  it('builds the attribution-strict rescue prompt with named and unnamed fallbacks', () => {
    const evidence = [{ speaker: 'Bob', text: 'I am doing kickboxing twice a week.' }];
    const named = buildAttributionRescuePrompt('What martial arts has Bob done?', evidence, ['Alice', 'Bob']);
    expect(named).toContain('spoken by Bob');
    expect(named).toContain('1. Bob: I am doing kickboxing twice a week.');
    expect(named).toContain('show Bob doing or saying what the question asks about');
    const empty = buildAttributionRescuePrompt('What does Carol collect?', [], ['Alice', 'Bob']);
    expect(empty).toContain('the participant named in the question');
    expect(empty).toContain('(no turn spoken by the named participant');
  });

  it('sums visibility per stratum, prices the probe and verifies all verdicts', () => {
    const input = positiveInput();
    const record = buildReadPolicySeededHeadroomGate(input, input.source.sha256);
    expect(record.schema).toBe(READ_POLICY_SEEDED_HEADROOM_SCHEMA);
    expect(record.metric).toBe(READ_POLICY_SEEDED_HEADROOM_METRIC);
    expect(record.limitations).toEqual(READ_POLICY_SEEDED_LIMITATIONS);
    expect(record.readings.counts).toEqual({ loss: 87, gain: 251, neutral: 96 });
    expect(record.readings.visibility.loss).toEqual({
      n: 87,
      inPack: 85,
      currentCheck: 9,
      currentRescue: 27,
      currentEither: 27,
      seededCheck: 67,
      seededRescue: 71,
      seededEither: 71,
    });
    expect(record.readings.visibility.gain).toEqual({
      n: 251,
      inPack: 243,
      currentCheck: 179,
      currentRescue: 14,
      currentEither: 179,
      seededCheck: 217,
      seededRescue: 21,
      seededEither: 217,
    });
    expect(record.readings.visibility.neutral.n).toBe(96);
    expect(record.readings.probe).toEqual(input.probe);
    expect(record.readings.thresholds).toEqual({
      lossesReductionTarget: 50,
      lossesHalvedTarget: 30,
      maxAnswerableLossShare: 0.2,
      mcnemarAlpha: 0.001,
      unparsedRateBound: 0.01,
      netGainAtLeast: 164,
    });
    expect(record.readings.previousFinalCorrect).toBe(1219);
    expect(record.readings.sotaGapPp).toBe(33.3203);
    expect(Object.values(record.verdicts).every(Boolean)).toBe(true);
    const lines = readPolicySeededHeadroomGateLines(record);
    expect(lines).toHaveLength(6);
    expect(lines.some((line) => line.includes('seededEither=71'))).toBe(true);
    expect(lines.some((line) => line.includes('replicationVerified=true'))).toBe(true);
    const recomputed = buildReadPolicySeededHeadroomGate(clone(input), input.source.sha256);
    expect(JSON.stringify(recomputed)).toBe(JSON.stringify(record));
    checkReadPolicySeededHeadroomGate(record, input, input.source.sha256);
  });

  it('flips each verdict when its own input drifts', () => {
    const base = positiveInput();
    const build = (input: ReadPolicySeededInput): Record<string, boolean> =>
      buildReadPolicySeededHeadroomGate(input, input.source.sha256).verdicts;
    const rowsAlign = clone(base);
    rowsAlign.rows.pop();
    expect(build(rowsAlign).rowsAlignWithR422).toBe(false);
    const lossPack = clone(base);
    for (const row of lossPack.rows) if (row.id.startsWith('loss-')) row.inPack = false;
    expect(build(lossPack).lossEvidenceInPack).toBe(false);
    const gainPack = clone(base);
    for (const row of gainPack.rows) if (row.id.startsWith('gain-')) row.inPack = false;
    expect(build(gainPack).gainEvidenceInPack).toBe(false);
    const noGain = clone(base);
    for (const row of noGain.rows) {
      if (row.id.startsWith('loss-')) {
        row.seededCheck = row.currentCheck;
        row.seededRescue = row.currentRescue;
      }
    }
    expect(build(noGain).seededCoversMoreLosses).toBe(false);
    const loseWitness = clone(base);
    for (const row of loseWitness.rows) {
      if (row.id.startsWith('gain-')) {
        row.currentCheck = true;
        row.seededCheck = false;
      }
    }
    expect(build(loseWitness).seededRetainsGainWitnesses).toBe(false);
    const shortPlan = clone(base);
    shortPlan.probe.rows = 430;
    expect(build(shortPlan).probePlanMatchesAbstained).toBe(false);
    const overCost = clone(base);
    overCost.probe.worstCaseCny = 3.5;
    expect(build(overCost).probeWorstCaseWithinCeiling).toBe(false);
    const wideExpected = clone(base);
    wideExpected.probe.expectedCnyHigh = 4;
    expect(build(wideExpected).probeExpectedRangeWithinCeiling).toBe(false);
  });

  it('rejects every malformed input field', () => {
    const base = positiveInput();
    const expectReject = (mutate: (input: ReadPolicySeededInput) => void, message: RegExp): void => {
      const input = clone(base);
      mutate(input);
      expect(() => buildReadPolicySeededHeadroomGate(input, base.source.sha256)).toThrow(message);
    };
    const rows = (input: ReadPolicySeededInput): ReadPolicySeededRow[] => input.rows as ReadPolicySeededRow[];
    const config = (input: ReadPolicySeededInput): Record<string, unknown> => input.config as unknown as Record<string, unknown>;
    const probe = (input: ReadPolicySeededInput): Record<string, unknown> => input.probe as unknown as Record<string, unknown>;
    expectReject((input) => (input.schema = 'other'), /^schema must be/);
    expectReject((input) => (input.config = null as never), /config must be an object/);
    expectReject((input) => (input.probe = null as never), /probe must be an object/);
    expectReject((input) => (input.rows = [null as never]), /row must be an object/);
    expectReject((input) => (input.source.sha256 = 'c'.repeat(64)), /does not match the fixture bytes/);
    expectReject((input) => ((input.config as unknown as { lane: string }).lane = 'other'), /config.lane must be/);
    expectReject((input) => ((input.config as unknown as { arm: string }).arm = ''), /config.arm must be/);
    expectReject(
      (input) => ((input.config as unknown as { readPolicy: string }).readPolicy = 'none'),
      /config.readPolicy must be/,
    );
    for (const field of ['splitTasks', 'baseCorrect', 'stagedFinalCorrect', 'previousFinalCorrect', 'probeRows', 'lossesReductionTarget'] as const) {
      expectReject((input) => (config(input)[field] = 1), new RegExp(`config.${field} does not match`));
    }
    expectReject((input) => (input.probe as unknown as Record<string, unknown>).rows = -1, /probe.rows must be/);
    expectReject((input) => (probe(input).worstCaseCny = -1), /probe.worstCaseCny must be/);
    expectReject((input) => (probe(input).maxCheckPromptChars = 999999), /maximum prompt length/);
    expectReject((input) => (probe(input).expectedCnyLow = 5), /expected cost range is inverted/);
    expectReject((input) => rows(input).push({ ...rows(input)[0]!, id: 'loss-0' }), /duplicate row/);
    expectReject((input) => ((rows(input)[0] as unknown as Record<string, unknown>).category = 9), /no category/);
    expectReject((input) => ((rows(input)[0] as unknown as Record<string, unknown>).adversarial = true), /adversarial must follow/);
    expectReject((input) => ((rows(input)[0] as unknown as Record<string, unknown>).adversarial = 'yes'), /no adversarial flag/);
    expectReject((input) => ((rows(input)[0] as unknown as Record<string, unknown>).baseCorrect = 'yes'), /baseCorrect/);
    expectReject((input) => ((rows(input)[0] as unknown as Record<string, unknown>).inPack = 1), /inPack must be boolean/);
    expectReject(
      (input) => ((rows(input)[0] as unknown as Record<string, unknown>).checkPromptChars = -1),
      /checkPromptChars must be a non-negative integer/,
    );
    expectReject((input) => (input.reference = [1 as unknown as string]), /reference must be a list of strings/);
    expectReject((input) => (input.notes = [1 as unknown as string]), /notes must be a list of strings/);
    expectReject((input) => (input.sources = []), /sources must name/);
    expectReject((input) => ((input.sources[0] as unknown as Record<string, unknown>).recordSha256 = 'x'), /malformed/);
    expectReject((input) => ((input.sources[0] as unknown as Record<string, unknown>).fixtureSha256 = 'x'), /malformed/);
    expectReject((input) => (input.sources[0] as unknown as Record<string, unknown>).derivedBy = 1, /malformed/);
    expectReject((input) => (input.rows = []), /rows must be a non-empty list/);
    expectReject(
      (input) => ((rows(input)[0] as unknown as Record<string, unknown>).id = ''),
      /row.id must be a non-empty string/,
    );
    const custom = clone(base) as ReadPolicySeededInput & { metric?: string };
    custom.metric = 'custom/metric';
    expect(buildReadPolicySeededHeadroomGate(custom, base.source.sha256).metric).toBe('custom/metric');
    const record = buildReadPolicySeededHeadroomGate(base, base.source.sha256);
    expect(() => checkReadPolicySeededHeadroomGate({ ...record, schema: 'other' }, base, base.source.sha256)).toThrow(
      'record schema mismatch',
    );
    expect(() =>
      checkReadPolicySeededHeadroomGate(record, base, 'f'.repeat(64)),
    ).toThrow('does not match the fixture bytes');
    const tampered = clone(record) as unknown as { readings: { n: number } };
    tampered.readings.n = 1;
    expect(() => checkReadPolicySeededHeadroomGate(tampered as never, base, base.source.sha256)).toThrow(
      'does not recompute',
    );
    expect((READ_POLICY_SEEDED_CONFIG as ReadPolicySeededHeadroomConfig).probeExpectedCnyHigh).toBe(0.7);
  });
});
