import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  PREMISE_LOCOMO_CATEGORIES,
  PREMISE_LOCOMO_CONFIG,
  PREMISE_LOCOMO_GATE_METRIC,
  PREMISE_LOCOMO_GATE_SCHEMA,
  PREMISE_LOCOMO_LIMITATIONS,
  buildMemoryPremiseLocomoGate,
  checkMemoryPremiseLocomoGate,
  locomoPackTurns,
  locomoPremiseFeatures,
  locomoPremiseSourceOf,
  memoryPremiseLocomoLines,
  validatePremiseLocomoInput,
  type PremiseLocomoInput,
  type PremiseLocomoRow,
} from '../memory-locomo-premise-gate.js';

const SHA = 'a'.repeat(64);

function sha256Hex(text: string): string {
  return createHash('sha256').update(text, 'utf8').digest('hex');
}

function row(
  id: string,
  category: PremiseLocomoRow['category'],
  overrides: Partial<PremiseLocomoRow> = {},
): PremiseLocomoRow {
  return {
    id,
    category,
    adversarial: category === 5,
    correct: true,
    replyAbstains: false,
    replyMatchesAdversarial: false,
    namedSpeaker: false,
    subjectMismatch: false,
    supportHits: 4,
    supportTerms: 4,
    groundedHits: 2,
    groundedTerms: 2,
    ...overrides,
  };
}

function baseRows(): readonly PremiseLocomoRow[] {
  return [
    row('a', 5, {
      correct: false,
      replyMatchesAdversarial: true,
      namedSpeaker: true,
      subjectMismatch: true,
      supportHits: 1,
      supportTerms: 4,
      groundedHits: 0,
      groundedTerms: 2,
    }),
    row('b', 5, {
      correct: true,
      replyAbstains: true,
      namedSpeaker: true,
      supportHits: 2,
      supportTerms: 4,
      groundedHits: 1,
      groundedTerms: 2,
    }),
    row('c', 1),
    row('d', 4, { correct: false, supportHits: 0, supportTerms: 4, groundedHits: 0, groundedTerms: 0 }),
  ];
}

function input(overrides: Partial<PremiseLocomoInput> = {}): PremiseLocomoInput {
  return {
    schema: PREMISE_LOCOMO_GATE_SCHEMA,
    source: { path: 'eval/fixtures/memory-locomo-premise-gate.json', sha256: SHA },
    config: { ...PREMISE_LOCOMO_CONFIG },
    sources: [
      {
        arm: PREMISE_LOCOMO_CONFIG.arm,
        record: 'eval/results/poc-memory-lane-full-locomo-window-r392.json',
        recordSha256: SHA,
        fixture: 'locomo-full.json',
        fixtureSha256: SHA,
        derivedBy: 'pnpm eval:memory-locomo-premise-gate -- --derive',
      },
    ],
    rows: baseRows(),
    reference: ['reference'],
    notes: ['note'],
    ...overrides,
  };
}

describe('memory-locomo-premise-gate module', () => {
  it('declares the schema, metric, config, categories and limitations', () => {
    expect(PREMISE_LOCOMO_GATE_SCHEMA).toBe('microglia.memory-locomo-premise-gate/1');
    expect(PREMISE_LOCOMO_GATE_METRIC).toBe('memory-locomo-premise@zero-call-support/1');
    expect(PREMISE_LOCOMO_CONFIG).toEqual({
      lane: 'locomo10',
      arm: 'cortex-notes-window-stem-concise-time',
      threshold: 0.5,
      abstainPhrase: 'no information available',
    });
    expect(PREMISE_LOCOMO_CATEGORIES).toEqual([1, 2, 3, 4, 5]);
    expect(PREMISE_LOCOMO_LIMITATIONS).toHaveLength(4);
    expect(PREMISE_LOCOMO_LIMITATIONS.join(' ')).toContain('counterfactuals');
  });

  it('reads the strata, the three feature AUCs and the three fixed abstain rules', () => {
    const record = buildMemoryPremiseLocomoGate(input(), SHA);
    expect(record.metric).toBe(PREMISE_LOCOMO_GATE_METRIC);
    expect(record.config).toEqual(PREMISE_LOCOMO_CONFIG);
    expect(record.sources).toEqual(input().sources);
    expect(record.reference).toEqual(['reference']);
    expect(record.notes).toEqual(['note']);
    expect(record.limitations).toEqual(PREMISE_LOCOMO_LIMITATIONS);
    expect(record.readings).toEqual({
      n: 4,
      answerable: {
        n: 2,
        correct: 1,
        accuracy: 0.5,
        meanSupport: 0.5,
        meanGrounding: 1,
        namedSpeaker: 0,
        attributionFlagged: 0,
        abstained: 0,
      },
      adversarial: {
        n: 2,
        correct: 1,
        accuracy: 0.5,
        meanSupport: 0.375,
        meanGrounding: 0.25,
        namedSpeaker: 2,
        attributionFlagged: 1,
        abstained: 1,
      },
      adversarialMatchedAnswer: 1,
      answerableAbstained: 0,
      features: [
        { name: 'support', auc: 0.5 },
        { name: 'grounding', auc: 0.625 },
        { name: 'attribution', auc: 0.75 },
      ],
      rules: [
        { name: 'supportBelowThreshold', flagged: 2, truePositives: 1, falsePositives: 1, deltaCorrect: 1, deltaPp: 25 },
        { name: 'groundingBelowThreshold', flagged: 1, truePositives: 1, falsePositives: 0, deltaCorrect: 1, deltaPp: 25 },
        { name: 'attributionMismatch', flagged: 1, truePositives: 1, falsePositives: 0, deltaCorrect: 1, deltaPp: 25 },
      ],
      headroomPp: 25,
    });
    expect(record.verdicts).toEqual({
      everyRowLabelled: true,
      stratumSizeMatchesOfficial: false,
      supportFeatureBelowSixty: true,
      groundingFeatureBelowSixtyFive: true,
      supportRuleNonPositive: false,
      groundingRuleNonPositive: false,
      attributionRulePositive: true,
      attributionDeltaBelowFivePoints: false,
      attributionFlagRateLifts: true,
      abstentionRareOnAdversarial: false,
      adversarialHeadroomAboveTenPoints: true,
      replicationVerified: false,
    });
  });

  it('flips each verdict when its own rows move the other way', () => {
    const emptyAdversarial = buildMemoryPremiseLocomoGate(
      input({ rows: [row('a', 1)] }),
      SHA,
    );
    expect(emptyAdversarial.readings.adversarial).toEqual({
      n: 0,
      correct: 0,
      accuracy: 0,
      meanSupport: 0,
      meanGrounding: 0,
      namedSpeaker: 0,
      attributionFlagged: 0,
      abstained: 0,
    });
    expect(emptyAdversarial.readings.features[0]).toEqual({ name: 'support', auc: 0 });
    expect(emptyAdversarial.verdicts).toMatchObject({
      everyRowLabelled: true,
      stratumSizeMatchesOfficial: false,
      attributionFlagRateLifts: false,
      abstentionRareOnAdversarial: false,
    });

    const strongSupport = buildMemoryPremiseLocomoGate(
      input({
        rows: [
          row('a', 5, { correct: false, supportHits: 0, supportTerms: 4 }),
          ...Array.from({ length: 20 }, (_, index) =>
            row(`s${String(index)}`, 1, { supportHits: 4, supportTerms: 4 }),
          ),
        ],
      }),
      SHA,
    );
    expect(strongSupport.readings.features[0]?.auc).toBe(1);
    expect(strongSupport.verdicts.supportFeatureBelowSixty).toBe(false);
    expect(strongSupport.verdicts.supportRuleNonPositive).toBe(false);

    const highSupportAdversarial = buildMemoryPremiseLocomoGate(
      input({
        rows: [
          row('a', 5, { correct: false, supportHits: 4, supportTerms: 4 }),
          ...Array.from({ length: 20 }, (_, index) => row(`s${String(index)}`, 1, { supportHits: 0, supportTerms: 4 })),
        ],
      }),
      SHA,
    );
    expect(highSupportAdversarial.readings.features[0]?.auc).toBe(0);
    expect(highSupportAdversarial.verdicts.supportFeatureBelowSixty).toBe(true);
    expect(highSupportAdversarial.verdicts.groundingFeatureBelowSixtyFive).toBe(true);
    expect(highSupportAdversarial.verdicts.supportRuleNonPositive).toBe(true);
    expect(highSupportAdversarial.verdicts.attributionRulePositive).toBe(false);

    const narrow = buildMemoryPremiseLocomoGate(
      input({
        rows: [
          row('a', 5, {
            correct: false,
            namedSpeaker: true,
            subjectMismatch: true,
            replyAbstains: true,
            replyMatchesAdversarial: true,
          }),
          row('b', 1),
        ],
      }),
      SHA,
    );
    expect(narrow.verdicts).toMatchObject({
      attributionFlagRateLifts: true,
      abstentionRareOnAdversarial: false,
      adversarialHeadroomAboveTenPoints: true,
      supportRuleNonPositive: true,
    });
    expect(narrow.readings.adversarialMatchedAnswer).toBe(0);
  });

  it('accepts the official stratum sizes and marks the replication verified', () => {
    const rows = [
      ...Array.from({ length: 446 }, (_, index) =>
        row(`a${String(index)}`, 5, { correct: false, supportHits: 0, supportTerms: 4 }),
      ),
      ...Array.from({ length: 1540 }, (_, index) => row(`s${String(index)}`, 1)),
    ];
    const record = buildMemoryPremiseLocomoGate(input({ rows }), SHA);
    expect(record.readings.answerable.n).toBe(1540);
    expect(record.readings.adversarial.n).toBe(446);
    expect(record.verdicts.stratumSizeMatchesOfficial).toBe(true);
    expect(record.readings.headroomPp).toBe(22.4572);
    expect(record.verdicts.replicationVerified).toBe(false);
  });

  it('validates the input and rejects every malformed field', () => {
    const base = input();
    expect(validatePremiseLocomoInput(base, SHA)).toBe(base);
    expect(buildMemoryPremiseLocomoGate(input({ metric: 'custom@1' }), SHA).metric).toBe('custom@1');
    const expectInvalid = (
      mutate: (value: Record<string, unknown>) => unknown,
      pattern: RegExp,
    ): void => {
      const value = JSON.parse(JSON.stringify(base)) as Record<string, unknown>;
      mutate(value);
      expect(() => validatePremiseLocomoInput(value, SHA)).toThrow(pattern);
    };
    expect(() => validatePremiseLocomoInput(null, SHA)).toThrow(/input must be an object/);
    expectInvalid((v) => (v['schema'] = 'other'), /schema must be/);
    expectInvalid((v) => (v['metric'] = ''), /metric must be/);
    expectInvalid((v) => (v['metric'] = 5), /metric must be/);
    expectInvalid((v) => (v['source'] = null), /source must be an object/);
    expectInvalid((v) => ((v['source'] as Record<string, unknown>)['path'] = ''), /source.path/);
    expectInvalid((v) => ((v['source'] as Record<string, unknown>)['sha256'] = 'b'.repeat(64)), /source.sha256/);
    expectInvalid((v) => (v['config'] = null), /config must be an object/);
    expectInvalid((v) => ((v['config'] as Record<string, unknown>)['lane'] = 'locomo'), /config.lane/);
    expectInvalid((v) => ((v['config'] as Record<string, unknown>)['arm'] = ''), /config.arm/);
    expectInvalid((v) => ((v['config'] as Record<string, unknown>)['threshold'] = 0.4), /config.threshold/);
    expectInvalid((v) => ((v['config'] as Record<string, unknown>)['abstainPhrase'] = 'none'), /config.abstainPhrase/);
    expectInvalid((v) => (v['sources'] = []), /sources must carry one entry/);
    expectInvalid((v) => (v['sources'] = [null]), /sources\[0\]/);
    expectInvalid(
      (v) => ((v['sources'] as Record<string, unknown>[])[0]!['arm'] = 'other'),
      /sources\[0\].arm/,
    );
    expectInvalid(
      (v) => ((v['sources'] as Record<string, unknown>[])[0]!['record'] = ''),
      /sources\[0\].record/,
    );
    expectInvalid(
      (v) => ((v['sources'] as Record<string, unknown>[])[0]!['fixture'] = ''),
      /sources\[0\].fixture/,
    );
    expectInvalid(
      (v) => ((v['sources'] as Record<string, unknown>[])[0]!['derivedBy'] = ''),
      /sources\[0\].derivedBy/,
    );
    expectInvalid(
      (v) => ((v['sources'] as Record<string, unknown>[])[0]!['recordSha256'] = 'zz'),
      /recordSha256 must be a sha256 hex/,
    );
    expectInvalid(
      (v) => ((v['sources'] as Record<string, unknown>[])[0]!['fixtureSha256'] = 7),
      /fixtureSha256 must be a sha256 hex/,
    );
    expectInvalid((v) => (v['rows'] = []), /rows must be a non-empty list/);
    expectInvalid((v) => (v['rows'] = [null]), /row 0 must be an object/);
    expectInvalid((v) => ((v['rows'] as Record<string, unknown>[])[0]!['id'] = ''), /row 0\.id/);
    expectInvalid((v) => ((v['rows'] as Record<string, unknown>[])[1]!['id'] = 'a'), /repeats id/);
    expectInvalid(
      (v) => ((v['rows'] as Record<string, unknown>[])[0]!['category'] = 0),
      /category must be 1\.\.5/,
    );
    expectInvalid(
      (v) => ((v['rows'] as Record<string, unknown>[])[0]!['adversarial'] = 'yes'),
      /adversarial must be a boolean/,
    );
    expectInvalid(
      (v) => ((v['rows'] as Record<string, unknown>[])[0]!['correct'] = 1),
      /correct must be a boolean/,
    );
    expectInvalid(
      (v) => ((v['rows'] as Record<string, unknown>[])[0]!['replyAbstains'] = 'no'),
      /replyAbstains must be a boolean/,
    );
    expectInvalid(
      (v) => ((v['rows'] as Record<string, unknown>[])[0]!['replyMatchesAdversarial'] = 0),
      /replyMatchesAdversarial must be a boolean/,
    );
    expectInvalid(
      (v) => ((v['rows'] as Record<string, unknown>[])[0]!['namedSpeaker'] = 'x'),
      /namedSpeaker must be a boolean/,
    );
    expectInvalid(
      (v) => ((v['rows'] as Record<string, unknown>[])[0]!['subjectMismatch'] = null),
      /subjectMismatch must be a boolean/,
    );
    expectInvalid(
      (v) => ((v['rows'] as Record<string, unknown>[])[0]!['supportHits'] = -1),
      /supportHits/,
    );
    expectInvalid(
      (v) => ((v['rows'] as Record<string, unknown>[])[0]!['supportTerms'] = 1.5),
      /supportTerms/,
    );
    expectInvalid(
      (v) => ((v['rows'] as Record<string, unknown>[])[0]!['groundedHits'] = '2'),
      /groundedHits/,
    );
    expectInvalid(
      (v) => ((v['rows'] as Record<string, unknown>[])[0]!['groundedTerms'] = -1),
      /groundedTerms/,
    );
    expectInvalid(
      (v) => ((v['rows'] as Record<string, unknown>[])[0]!['supportHits'] = 9),
      /supportHits cannot exceed/,
    );
    expectInvalid(
      (v) => ((v['rows'] as Record<string, unknown>[])[0]!['groundedHits'] = 9),
      /groundedHits cannot exceed/,
    );
    expectInvalid(
      (v) => ((v['rows'] as Record<string, unknown>[])[0]!['category'] = 1),
      /adversarial must match category 5/,
    );
    expectInvalid((v) => ((v['rows'] as Record<string, unknown>[])[0]!['adversarial'] = false), /adversarial must match/);
    expectInvalid((v) => (v['reference'] = 'x'), /reference must be a list/);
    expectInvalid((v) => (v['notes'] = [1]), /notes must be a list/);
  });

  it('recomputes byte for byte and refuses a drifted record', () => {
    const record = buildMemoryPremiseLocomoGate(input(), SHA);
    expect(() => checkMemoryPremiseLocomoGate(record, input(), SHA)).not.toThrow();
    expect(() =>
      checkMemoryPremiseLocomoGate({ ...record, metric: 'drifted' } as typeof record, input(), SHA),
    ).toThrow(/does not recompute/);
    expect(() =>
      checkMemoryPremiseLocomoGate(null as unknown as typeof record, input(), SHA),
    ).toThrow(/schema mismatch/);
    expect(() =>
      checkMemoryPremiseLocomoGate({ ...record, schema: 'other' } as typeof record, input(), SHA),
    ).toThrow(/schema mismatch/);
    expect(() => validatePremiseLocomoInput(input(), 'b'.repeat(64))).toThrow(/source\.sha256/);
  });

  it('prints the reading lines and derives a source record', () => {
    const record = buildMemoryPremiseLocomoGate(input(), SHA);
    const lines = memoryPremiseLocomoLines(record);
    expect(lines).toHaveLength(10);
    expect(lines[0]).toContain('n=4 answerable=2@0.5000 adversarial=2@0.5000 headroomPp=25.0000');
    expect(lines[1]).toContain('adversarialMatchedAnswer=1 adversarialAbstained=1 answerableAbstained=0');
    expect(lines[2]).toContain('attributionFlagged answerable=0 adversarial=1');
    expect(lines[3]).toBe('[memory-locomo-premise] feature=support auc=0.5000');
    expect(lines[8]).toContain('rule=attributionMismatch flagged=1 tp=1 fp=0 deltaCorrect=1 deltaPp=25.0000');
    expect(lines[9]).toContain('replicationVerified=false');
    expect(locomoPremiseSourceOf('fixture.json', 'bytes')).toEqual({
      path: 'fixture.json',
      sha256: sha256Hex('bytes'),
    });
  });

  it('splits rendered window packs into speaker turns', () => {
    const rendered = [
      '- [D1:1 @ 1:00 pm on 8 May, 2023] Caroline: I ran a charity race [D2:1 @ 2:00 pm on 9 June, 2023] Melanie: My adoption agency helps kids',
      '- [D3:1 @ 3:00 pm on 10 July, 2023] Melanie: unrelated',
    ].join('\n');
    expect(locomoPackTurns(rendered)).toEqual([
      { speaker: 'Caroline', text: 'I ran a charity race ' },
      { speaker: 'Melanie', text: 'My adoption agency helps kids\n- ' },
      { speaker: 'Melanie', text: 'unrelated' },
    ]);
    expect(locomoPackTurns('no turns here')).toEqual([]);
    expect(
      locomoPackTurns(
        '[D @ 1:00 pm on 8 May, 2023] A: x [D1 @ 1:00 pm on 8 May, 2023] B: x ' +
          '[D1: @ 1:00 pm on 8 May, 2023] C: x [D1:1 @ ] D: x ' +
          '[D1:2 @ 1:00 pm on 8 May, 2023]: empty speaker [D1:3 @ 1:00 pm on 8 May, 2023]   : ' +
          'whitespace speaker [D1:4 @ 1:00 pm on 8 May, 2023] Caroline: ok ' +
          '[D1:5 @ 1:00 pm on 8 May, 2023]',
      ),
    ).toEqual([
      { speaker: '', text: 'whitespace speaker ' },
      { speaker: 'Caroline', text: 'ok [D1:5 @ 1:00 pm on 8 May, 2023]' },
    ]);
  });

  it('measures support, grounding, attribution and abstention features on one pack', () => {
    const rendered =
      '- [D1:1 @ 1:00 pm on 8 May, 2023] Melanie: I ran a charity race for mental health [D1:2 @ 1:05 pm on 8 May, 2023] Caroline: That sounds great';
    const mismatch = locomoPremiseFeatures(
      rendered,
      'What did Caroline realize after her charity race?',
      'Self-care is important',
      ['Caroline', 'Melanie'],
      'self-care is important',
    );
    expect(mismatch).toEqual({
      replyAbstains: false,
      replyMatchesAdversarial: true,
      namedSpeaker: true,
      subjectMismatch: true,
      supportHits: 2,
      supportTerms: 5,
      groundedHits: 0,
      groundedTerms: 3,
    });
    const matched = locomoPremiseFeatures(rendered, 'What did Melanie run?', 'Not mentioned', [
      'Caroline',
      'Melanie',
    ]);
    expect(matched).toEqual({
      replyAbstains: true,
      replyMatchesAdversarial: false,
      namedSpeaker: true,
      subjectMismatch: false,
      supportHits: 0,
      supportTerms: 1,
      groundedHits: 0,
      groundedTerms: 2,
    });
    const unnamed = locomoPremiseFeatures(rendered, 'Who is the best?', 'unknown', ['Caroline', 'Melanie']);
    expect(unnamed).toEqual({
      replyAbstains: false,
      replyMatchesAdversarial: false,
      namedSpeaker: false,
      subjectMismatch: false,
      supportHits: 0,
      supportTerms: 1,
      groundedHits: 0,
      groundedTerms: 1,
    });
    const emptyTurn = locomoPremiseFeatures(
      '- [D1:1 @ 1:00 pm on 8 May, 2023] Melanie: hello there',
      'What did Caroline realize about the charity race?',
      '',
      ['Caroline', 'Melanie'],
    );
    expect(emptyTurn.subjectMismatch).toBe(false);
    expect(emptyTurn.groundedTerms).toBe(0);
  });
});
