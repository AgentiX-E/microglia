import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  READ_RESIDUAL_BUCKETS,
  READ_RESIDUAL_CATEGORIES,
  READ_RESIDUAL_CONFIG,
  READ_RESIDUAL_GATE_METRIC,
  READ_RESIDUAL_GATE_SCHEMA,
  READ_RESIDUAL_LIMITATIONS,
  READ_RESIDUAL_OUTCOMES,
  buildReadResidualGate,
  checkReadResidualGate,
  readResidualBucketOf,
  readResidualGateLines,
  readResidualSha256,
  validateReadResidualInput,
  type MemoryReadResidualRecord,
  type ReadResidualInput,
  type ReadResidualRow,
} from '../memory-locomo-read-residual-gate.js';

const SHA = 'a'.repeat(64);

function baseRow(id: string, patch: Partial<ReadResidualRow> = {}): ReadResidualRow {
  return {
    id,
    category: 1,
    adversarial: false,
    baseCorrect: true,
    finalCorrect: true,
    citationMissing: false,
    outcome: 'outside',
    flagged: false,
    goldTerms: 1,
    replyGoldHits: 0,
    exactSubstring: false,
    abstentionReply: false,
    replyTokens: 1,
    replyChars: 4,
    packAvailable: false,
    ...patch,
  };
}

function residualRow(id: string, patch: Partial<ReadResidualRow>): ReadResidualRow {
  return baseRow(id, {
    baseCorrect: false,
    finalCorrect: false,
    ...patch,
  });
}

function gateRows(): ReadResidualRow[] {
  return [
    residualRow('policy', {
      category: 1,
      baseCorrect: true,
      finalCorrect: false,
      outcome: 'abstained',
      flagged: true,
      goldTerms: 3,
      replyGoldHits: 3,
      exactSubstring: true,
      packAvailable: true,
    }),
    residualRow('exact', {
      category: 1,
      goldTerms: 2,
      replyGoldHits: 2,
      exactSubstring: true,
      packAvailable: true,
    }),
    residualRow('majority', {
      category: 2,
      citationMissing: true,
      goldTerms: 4,
      replyGoldHits: 2,
      packAvailable: true,
    }),
    residualRow('partial', { category: 2, goldTerms: 4, replyGoldHits: 1 }),
    residualRow('none', { category: 3, goldTerms: 3, packAvailable: true }),
    residualRow('abstain', {
      category: 3,
      goldTerms: 3,
      abstentionReply: true,
    }),
    residualRow('goldless', {
      category: 1,
      goldTerms: 0,
      exactSubstring: true,
    }),
    residualRow('adv-unflagged', {
      category: 5,
      adversarial: true,
      goldTerms: 0,
    }),
    residualRow('adv-released', {
      category: 5,
      adversarial: true,
      outcome: 'released',
      flagged: true,
      goldTerms: 0,
      packAvailable: true,
    }),
    residualRow('adv-outside', {
      category: 5,
      adversarial: true,
      outcome: 'outside',
      flagged: true,
      goldTerms: 0,
    }),
    residualRow('flagged-abstain', {
      category: 2,
      outcome: 'abstained',
      flagged: true,
      goldTerms: 2,
      replyGoldHits: 2,
      packAvailable: true,
    }),
    baseRow('ok-outside', { category: 4 }),
    baseRow('ok-abstained-adv', {
      category: 4,
      adversarial: true,
      baseCorrect: false,
      outcome: 'abstained',
      flagged: true,
      goldTerms: 0,
    }),
  ];
}

function padToSplit(rows: readonly ReadResidualRow[]): ReadResidualRow[] {
  const padded = [...rows];
  for (let index = padded.length; index < READ_RESIDUAL_CONFIG.splitTasks; index += 1) {
    padded.push(
      baseRow(`pad-${String(index)}`, {
        category: READ_RESIDUAL_CATEGORIES[index % 5]!,
      }),
    );
  }
  return padded;
}

function gateInput(overrides: Partial<ReadResidualInput> = {}): ReadResidualInput {
  return {
    schema: READ_RESIDUAL_GATE_SCHEMA,
    source: { path: 'eval/fixtures/memory-locomo-read-residual-gate.json', sha256: SHA },
    config: { ...READ_RESIDUAL_CONFIG },
    sources: [
      {
        record: 'eval/results/poc-memory-lane-full-locomo-window-r392.json',
        recordSha256: SHA,
        fixture: 'locomo-full.json',
        fixtureSha256: SHA,
        derivedBy: 'pnpm eval:memory-locomo-read-residual-gate -- --derive',
      },
    ],
    rows: padToSplit(gateRows()),
    reference: ['reference'],
    notes: ['note'],
    ...overrides,
  };
}

describe('memory-locomo-read-residual module', () => {
  it('declares schema, metric, config, buckets and limitations', () => {
    expect(READ_RESIDUAL_GATE_SCHEMA).toBe('microglia.memory-locomo-read-residual-gate/1');
    expect(READ_RESIDUAL_GATE_METRIC).toBe('memory-locomo-read-residual@error-taxonomy/1');
    expect(READ_RESIDUAL_CONFIG).toEqual({
      lane: 'locomo10',
      arm: 'cortex-notes-window-stem-concise-time',
      splitTasks: 1986,
      baseCorrect: 1047,
      finalCorrect: 1208,
      residualErrors: 778,
      answerableLoss: 86,
      packAvailableErrors: 520,
      majorityShare: 0.5,
      sotaReferenceAccuracy: 0.947,
    });
    expect(READ_RESIDUAL_LIMITATIONS).toHaveLength(4);
    expect(READ_RESIDUAL_OUTCOMES).toEqual(['outside', 'released', 'abstained']);
    expect(READ_RESIDUAL_BUCKETS).toHaveLength(10);
    expect(READ_RESIDUAL_CATEGORIES).toEqual([1, 2, 3, 4, 5]);
    expect(readResidualSha256('bytes')).toBe(createHash('sha256').update('bytes').digest('hex'));
    expect(readResidualBucketOf(baseRow('ok'))).toBeNull();
    expect(readResidualBucketOf(baseRow('ok2', { adversarial: true, baseCorrect: false, outcome: 'abstained' }))).toBeNull();
  });

  it('classifies every residual row into one exclusive bucket', () => {
    const record = buildReadResidualGate(gateInput(), SHA);
    expect(record.metric).toBe(READ_RESIDUAL_GATE_METRIC);
    expect(record.readings.n).toBe(1986);
    expect(record.readings.baseCorrect).toBe(1975);
    expect(record.readings.baseAccuracy).toBe(0.9945);
    expect(record.readings.finalCorrect).toBe(1975);
    expect(record.readings.finalAccuracy).toBe(0.9945);
    expect(record.readings.gapToSotaPp).toBe(-4.75);
    expect(record.readings.residualErrors).toBe(11);
    expect(record.readings.residualShare).toBe(0.0055);
    expect(record.readings.policyLoss).toBe(1);
    expect(record.readings.answerTrimCandidates).toBe(3);
    expect(record.readings.exactGoldSubstring).toBe(1);
    expect(record.readings.goldStemsMajority).toBe(2);
    expect(record.readings.goldStemsPartial).toBe(1);
    expect(record.readings.goldStemsNone).toBe(1);
    expect(record.readings.abstentionReplies).toBe(1);
    expect(record.readings.goldless).toBe(1);
    expect(record.readings.adversarialUnflagged).toBe(1);
    expect(record.readings.adversarialReleased).toBe(1);
    expect(record.readings.adversarialOutside).toBe(1);
    expect(record.readings.adversarialErrors).toBe(3);
    expect(record.readings.packAvailableErrors).toBe(6);
    expect(record.readings.packAvailableAmongResidual).toBe(0.5455);
    expect(record.readings.citationMissingErrors).toBe(1);
    expect(record.readings.buckets.map((entry) => entry.bucket)).toEqual([...READ_RESIDUAL_BUCKETS]);
    expect(record.readings.buckets.map((entry) => entry.n)).toEqual([1, 1, 2, 1, 1, 1, 1, 1, 1, 1]);
    expect(record.readings.buckets.map((entry) => entry.packAvailable)).toEqual([1, 1, 2, 0, 1, 0, 0, 0, 1, 0]);
    expect(record.readings.categories).toEqual([
      {
        category: 1,
        n: 398,
        residual: 3,
        policyLoss: 1,
        exactGoldSubstring: 1,
        goldStemsMajority: 0,
        goldStemsPartial: 0,
        goldStemsNone: 0,
        abstentionReply: 0,
        goldless: 1,
        adversarial: 0,
      },
      {
        category: 2,
        n: 397,
        residual: 3,
        policyLoss: 0,
        exactGoldSubstring: 0,
        goldStemsMajority: 2,
        goldStemsPartial: 1,
        goldStemsNone: 0,
        abstentionReply: 0,
        goldless: 0,
        adversarial: 0,
      },
      {
        category: 3,
        n: 396,
        residual: 2,
        policyLoss: 0,
        exactGoldSubstring: 0,
        goldStemsMajority: 0,
        goldStemsPartial: 0,
        goldStemsNone: 1,
        abstentionReply: 1,
        goldless: 0,
        adversarial: 0,
      },
      {
        category: 4,
        n: 397,
        residual: 0,
        policyLoss: 0,
        exactGoldSubstring: 0,
        goldStemsMajority: 0,
        goldStemsPartial: 0,
        goldStemsNone: 0,
        abstentionReply: 0,
        goldless: 0,
        adversarial: 0,
      },
      {
        category: 5,
        n: 398,
        residual: 3,
        policyLoss: 0,
        exactGoldSubstring: 0,
        goldStemsMajority: 0,
        goldStemsPartial: 0,
        goldStemsNone: 0,
        abstentionReply: 0,
        goldless: 0,
        adversarial: 3,
      },
    ]);
    expect(record.verdicts).toEqual({
      rowsAligned: true,
      baseMatchesRecordedScore: false,
      finalMatchesStagedGate: false,
      residualMatchesStagedGate: false,
      bucketsPartitionResidual: true,
      packAvailableMatchesRawEvidence: false,
      policyLossMatchesAnswerableLoss: false,
      answerTrimCandidatesAboveZero: true,
      selectionCandidatesAboveZero: true,
      mostResidualPackAvailable: true,
      adversarialUnflaggedDominates: false,
      replicationVerified: false,
    });
    const lines = readResidualGateLines(record);
    expect(lines).toHaveLength(6);
    expect(lines[0]).toContain('n=1986 baseCorrect=1975 baseAccuracy=0.9945 finalCorrect=1975 finalAccuracy=0.9945');
    expect(lines[1]).toContain('policy_loss=1(pack1) exact_gold_substring=1(pack1)');
    expect(lines[2]).toContain('policyLoss=1 answerTrim=3(exact=1,majority=2)');
    expect(lines[3]).toContain('unflagged=1 released=1 outside=1 total=3');
    expect(lines[4]).toContain('cat1=n398/res3/policy1/exact1/maj0/part0/none0/abst0/goldless1/adv0');
    expect(lines[5]).toContain('rowsAligned=true');
    expect(lines[5]).toContain('replicationVerified=false');
  });

  it('handles a split with no residual errors', () => {
    const rows = Array.from({ length: READ_RESIDUAL_CONFIG.splitTasks }, (_, index) =>
      baseRow(`clean-${String(index)}`, { category: READ_RESIDUAL_CATEGORIES[index % 5]! }),
    );
    const record = buildReadResidualGate(gateInput({ rows, metric: 'custom-metric' }), SHA);
    expect(record.metric).toBe('custom-metric');
    expect(record.readings.residualErrors).toBe(0);
    expect(record.readings.residualShare).toBe(0);
    expect(record.readings.packAvailableAmongResidual).toBe(0);
    expect(record.verdicts.bucketsPartitionResidual).toBe(true);
    expect(record.verdicts.answerTrimCandidatesAboveZero).toBe(false);
    expect(record.verdicts.selectionCandidatesAboveZero).toBe(false);
    expect(record.verdicts.mostResidualPackAvailable).toBe(false);
    expect(record.verdicts.adversarialUnflaggedDominates).toBe(false);
    expect(record.verdicts.replicationVerified).toBe(false);
  });


  it('holds every verdict on a split shaped like the official one', () => {
    const rows: ReadResidualRow[] = [];
    for (let index = 0; index < READ_RESIDUAL_CONFIG.splitTasks; index += 1) {
      const category = READ_RESIDUAL_CATEGORIES[index % 5]!;
      if (index < 1047) {
        if (index >= 961) {
          rows.push(
            residualRow(`official-${String(index)}`, {
              category,
              baseCorrect: true,
              finalCorrect: false,
              outcome: 'abstained',
              flagged: true,
              goldTerms: 1,
            }),
          );
        } else {
          rows.push(baseRow(`official-${String(index)}`, { category }));
        }
        continue;
      }
      if (index < 1294) {
        rows.push(
          residualRow(`official-${String(index)}`, {
            category,
            adversarial: true,
            finalCorrect: true,
            outcome: 'abstained',
            flagged: true,
            goldTerms: 0,
          }),
        );
        continue;
      }
      const position = index - 1294;
      const packAvailable = position < 520;
      if (position < 9) {
        rows.push(
          residualRow(`official-${String(index)}`, {
            category,
            goldTerms: 2,
            replyGoldHits: 2,
            exactSubstring: true,
            packAvailable,
          }),
        );
      } else if (position < 89) {
        rows.push(
          residualRow(`official-${String(index)}`, {
            category,
            goldTerms: 2,
            replyGoldHits: 1,
            packAvailable,
          }),
        );
      } else if (position < 276) {
        rows.push(
          residualRow(`official-${String(index)}`, {
            category,
            goldTerms: 4,
            replyGoldHits: 1,
            packAvailable,
          }),
        );
      } else if (position < 515) {
        rows.push(
          residualRow(`official-${String(index)}`, {
            category,
            goldTerms: 2,
            replyGoldHits: 0,
            packAvailable,
          }),
        );
      } else if (position < 539) {
        rows.push(
          residualRow(`official-${String(index)}`, {
            category,
            goldTerms: 2,
            replyGoldHits: 0,
            abstentionReply: true,
            packAvailable,
          }),
        );
      } else if (position < 543) {
        rows.push(
          residualRow(`official-${String(index)}`, {
            category,
            goldTerms: 0,
            packAvailable,
          }),
        );
      } else if (position < 660) {
        rows.push(
          residualRow(`official-${String(index)}`, {
            category: 5,
            adversarial: true,
            outcome: 'outside',
            flagged: false,
            goldTerms: 0,
            packAvailable,
          }),
        );
      } else if (position < 689) {
        rows.push(
          residualRow(`official-${String(index)}`, {
            category: 5,
            adversarial: true,
            outcome: 'released',
            flagged: true,
            goldTerms: 0,
            packAvailable,
          }),
        );
      } else {
        rows.push(
          residualRow(`official-${String(index)}`, {
            category: 5,
            adversarial: true,
            outcome: 'outside',
            flagged: true,
            goldTerms: 0,
            packAvailable,
          }),
        );
      }
    }
    const record = buildReadResidualGate(gateInput({ rows }), SHA);
    expect(record.readings.policyLoss).toBe(86);
    expect(record.readings.packAvailableErrors).toBe(520);
    expect(record.verdicts).toEqual({
      rowsAligned: true,
      baseMatchesRecordedScore: true,
      finalMatchesStagedGate: true,
      residualMatchesStagedGate: true,
      bucketsPartitionResidual: true,
      packAvailableMatchesRawEvidence: true,
      policyLossMatchesAnswerableLoss: true,
      answerTrimCandidatesAboveZero: true,
      selectionCandidatesAboveZero: true,
      mostResidualPackAvailable: true,
      adversarialUnflaggedDominates: true,
      replicationVerified: true,
    });
  });

  it('validates inputs and recomputes byte for byte', () => {
    const record = buildReadResidualGate(gateInput(), SHA);
    expect(() => validateReadResidualInput(gateInput(), SHA)).not.toThrow();
    expect(() => checkReadResidualGate(record, gateInput(), SHA)).not.toThrow();
    expect(() =>
      checkReadResidualGate({ ...record, metric: 'drifted' } as MemoryReadResidualRecord, gateInput(), SHA),
    ).toThrow(/does not recompute/);
    expect(() => checkReadResidualGate(null as unknown as MemoryReadResidualRecord, gateInput(), SHA)).toThrow(
      /schema mismatch/,
    );
    expect(() => validateReadResidualInput(gateInput({ schema: 'other' }), SHA)).toThrow(/schema must be/);
    expect(() =>
      validateReadResidualInput(gateInput({ source: { path: 'x', sha256: 'b'.repeat(64) } }), SHA),
    ).toThrow(/source.sha256/);
    expect(() =>
      validateReadResidualInput(
        gateInput({ source: { path: 'x', sha256: 'not-a-digest' } }),
        'not-a-digest',
      ),
    ).toThrow(/source.sha256/);
    expect(() =>
      validateReadResidualInput(gateInput({ config: null as unknown as ReadResidualInput['config'] }), SHA),
    ).toThrow(/config must be/);
    const configMutations: Array<[string, unknown]> = [
      ['lane', 'other'],
      ['arm', 'other'],
      ['splitTasks', 1],
      ['baseCorrect', 1],
      ['finalCorrect', 1],
      ['residualErrors', 1],
      ['answerableLoss', 1],
      ['packAvailableErrors', 1],
      ['majorityShare', 0.9],
      ['sotaReferenceAccuracy', 0.9],
    ];
    for (const [field, value] of configMutations) {
      expect(() =>
        validateReadResidualInput(
          gateInput({ config: { ...READ_RESIDUAL_CONFIG, [field]: value } as unknown as ReadResidualInput['config'] }),
          SHA,
        ),
      ).toThrow(/config does not match/);
    }
    expect(() => validateReadResidualInput(gateInput({ sources: [] }), SHA)).toThrow(/at least one source/);
    expect(() =>
      validateReadResidualInput(gateInput({ sources: [null as unknown as ReadResidualInput['sources'][number]] }), SHA),
    ).toThrow(/source must be/);
    const baseSource = gateInput().sources[0]!;
    const sourceMutations: Array<[Record<string, unknown>, RegExp]> = [
      [{ record: '' }, /source.record/],
      [{ recordSha256: 'bad' }, /recordSha256 must be a sha256/],
      [{ recordSha256: 4 }, /source.recordSha256/],
      [{ fixture: '' }, /source.fixture/],
      [{ fixtureSha256: 'bad' }, /fixtureSha256 must be a sha256/],
      [{ fixtureSha256: 4 }, /source.fixtureSha256/],
      [{ derivedBy: '' }, /source.derivedBy/],
    ];
    for (const [patch, pattern] of sourceMutations) {
      expect(() =>
        validateReadResidualInput(
          gateInput({ sources: [{ ...baseSource, ...patch } as unknown as ReadResidualInput['sources'][number]] }),
          SHA,
        ),
      ).toThrow(pattern);
    }
    expect(() =>
      validateReadResidualInput(gateInput({ rows: null as unknown as ReadResidualRow[] }), SHA),
    ).toThrow(/rows must carry/);
    expect(() => validateReadResidualInput(gateInput({ rows: [] }), SHA)).toThrow(/rows must carry/);
    expect(() => validateReadResidualInput(gateInput({ reference: [] }), SHA)).toThrow(/reference/);
    expect(() => validateReadResidualInput(gateInput({ reference: [1 as unknown as string] }), SHA)).toThrow(/reference/);
    expect(() => validateReadResidualInput(gateInput({ notes: [] }), SHA)).toThrow(/notes/);
    expect(() => validateReadResidualInput(gateInput({ notes: [''] }), SHA)).toThrow(/notes/);
    expect(() =>
      validateReadResidualInput(gateInput({ rows: padToSplit([null as unknown as ReadResidualRow]) }), SHA),
    ).toThrow(/row must be/);
    const badRow = (patch: Record<string, unknown>) => baseRow('bad', patch as Partial<ReadResidualRow>);
    expect(() => validateReadResidualInput(gateInput({ rows: padToSplit([badRow({ id: '' })]) }), SHA)).toThrow(/row.id/);
    expect(() => validateReadResidualInput(gateInput({ rows: padToSplit([badRow({ category: 9 })]) }), SHA)).toThrow(/category/);
    expect(() => validateReadResidualInput(gateInput({ rows: padToSplit([badRow({ outcome: 'x' })]) }), SHA)).toThrow(
      /outcome must be/,
    );
    for (const field of [
      'adversarial',
      'baseCorrect',
      'finalCorrect',
      'citationMissing',
      'flagged',
      'exactSubstring',
      'abstentionReply',
      'packAvailable',
    ] as const) {
      expect(() => validateReadResidualInput(gateInput({ rows: padToSplit([badRow({ [field]: 'x' })]) }), SHA)).toThrow(
        /must be boolean/,
      );
    }
    for (const field of ['goldTerms', 'replyGoldHits', 'replyTokens', 'replyChars'] as const) {
      expect(() => validateReadResidualInput(gateInput({ rows: padToSplit([badRow({ [field]: -1 })]) }), SHA)).toThrow(
        /must be a non-negative integer/,
      );
    }
    expect(() => validateReadResidualInput(gateInput({ rows: padToSplit([badRow({ replyGoldHits: 1.5 })]) }), SHA)).toThrow(
      /must be a non-negative integer/,
    );
    expect(() =>
      validateReadResidualInput(gateInput({ rows: padToSplit([badRow({ goldTerms: 1, replyGoldHits: 2 })]) }), SHA),
    ).toThrow(/replyGoldHits exceeds goldTerms/);
    expect(() =>
      validateReadResidualInput(gateInput({ rows: padToSplit([badRow({ replyTokens: 5, replyChars: 2 })]) }), SHA),
    ).toThrow(/replyTokens exceeds replyChars/);
    expect(() =>
      validateReadResidualInput(
        gateInput({ rows: padToSplit([badRow({ baseCorrect: false, outcome: 'outside', finalCorrect: true })]) }),
        SHA,
      ),
    ).toThrow(/finalCorrect disagrees/);
    const first = gateRows()[0]!;
    expect(() => validateReadResidualInput(gateInput({ rows: padToSplit([first, first]) }), SHA)).toThrow(
      /duplicate row/,
    );
  });
});
