import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  POLARITY_LOCOMO_CATEGORIES,
  POLARITY_LOCOMO_CONFIG,
  POLARITY_LOCOMO_GATE_METRIC,
  POLARITY_LOCOMO_GATE_SCHEMA,
  POLARITY_LOCOMO_LIMITATIONS,
  buildMemoryPolarityLocomoGate,
  checkMemoryPolarityLocomoGate,
  locomoPolaritySourceOf,
  locomoRanks,
  locomoReadPolicies,
  memoryPolarityLocomoLines,
  validatePolarityLocomoInput,
  type PolarityLocomoInput,
  type PolarityLocomoRow,
} from '../memory-locomo-polarity-gate.js';

const SHA = 'a'.repeat(64);

function sha256Hex(text: string): string {
  return createHash('sha256').update(text, 'utf8').digest('hex');
}

function row(
  id: string,
  category: PolarityLocomoRow['category'],
  polarity: PolarityLocomoRow['polarity'],
  ranks: { readonly before: number; readonly head: number; readonly tail: number },
  framed: { readonly head: boolean; readonly tail: boolean } = { head: true, tail: true },
): PolarityLocomoRow {
  return {
    id,
    category,
    polarity,
    correct: true,
    rankBefore: ranks.before,
    rankAfterHead: ranks.head,
    rankAfterTail: ranks.tail,
    framedHead: framed.head,
    framedTail: framed.tail,
  };
}

function baseRows(): readonly PolarityLocomoRow[] {
  return [
    row('a', 1, 'current', { before: 1, head: 4, tail: 1 }),
    row('b', 1, 'current', { before: 1, head: 4, tail: 1 }),
    row('c', 2, 'current', { before: 2, head: 2, tail: 2 }),
    row('d', 4, 'current', { before: 3, head: 1, tail: 3 }),
  ];
}

function input(overrides: Partial<PolarityLocomoInput> = {}): PolarityLocomoInput {
  return {
    schema: POLARITY_LOCOMO_GATE_SCHEMA,
    source: { path: 'eval/fixtures/memory-locomo-polarity-gate.json', sha256: SHA },
    config: { ...POLARITY_LOCOMO_CONFIG },
    lineStats: { lines: 20, datedLines: 20 },
    sources: [
      {
        arm: POLARITY_LOCOMO_CONFIG.arm,
        record: 'eval/results/poc-memory-lane-full-locomo-window-r392.json',
        recordSha256: SHA,
        fixture: 'locomo-full.json',
        fixtureSha256: SHA,
        derivedBy: 'pnpm eval:memory-locomo-polarity-gate -- --derive',
      },
    ],
    rows: baseRows(),
    reference: ['reference'],
    notes: ['note'],
    ...overrides,
  };
}

describe('memory-locomo-polarity-gate module', () => {
  it('declares the schema, metric, config, categories and limitations', () => {
    expect(POLARITY_LOCOMO_GATE_SCHEMA).toBe('microglia.memory-locomo-polarity-gate/1');
    expect(POLARITY_LOCOMO_GATE_METRIC).toBe('memory-locomo-polarity@read-policy/1');
    expect(POLARITY_LOCOMO_CONFIG).toEqual({
      lane: 'locomo10',
      arm: 'cortex-notes-window-stem-concise-time',
      headLines: 3,
    });
    expect(POLARITY_LOCOMO_CATEGORIES).toEqual([1, 2, 3, 4, 5]);
    expect(POLARITY_LOCOMO_LIMITATIONS).toHaveLength(4);
    expect(POLARITY_LOCOMO_LIMITATIONS.join(' ')).toContain('paid pairing');
  });

  it('reads the two policies, per-category top-1 and all verdicts on a degrading head policy', () => {
    const record = buildMemoryPolarityLocomoGate(input(), SHA);
    expect(record.metric).toBe(POLARITY_LOCOMO_GATE_METRIC);
    expect(record.readings).toEqual({
      n: 4,
      lines: 20,
      datedLines: 20,
      framedHead: 4,
      framedTail: 4,
      goldInPack: 4,
      pastShare: 0,
      baseline: { top1: 2, top3: 4, mrr: 0.7083, improved: 0, worsened: 0 },
      head: { top1: 1, top3: 2, mrr: 0.5, improved: 1, worsened: 2 },
      tail: { top1: 2, top3: 4, mrr: 0.7083, improved: 0, worsened: 0 },
      byCategory: [
        { category: 1, n: 2, goldInPack: 2, top1Before: 2, top1Head: 0, top1Tail: 2, improvedHead: 0, worsenedHead: 2 },
        { category: 2, n: 1, goldInPack: 1, top1Before: 0, top1Head: 0, top1Tail: 0, improvedHead: 0, worsenedHead: 0 },
        { category: 3, n: 0, goldInPack: 0, top1Before: 0, top1Head: 0, top1Tail: 0, improvedHead: 0, worsenedHead: 0 },
        { category: 4, n: 1, goldInPack: 1, top1Before: 0, top1Head: 1, top1Tail: 0, improvedHead: 1, worsenedHead: 0 },
        { category: 5, n: 0, goldInPack: 0, top1Before: 0, top1Head: 0, top1Tail: 0, improvedHead: 0, worsenedHead: 0 },
      ],
    });
    expect(record.verdicts).toEqual({
      datedParsingComplete: true,
      bothPoliciesFrameEveryRow: true,
      headPolicyLowersTop1: true,
      headPolicyLowersMrr: true,
      headPolicyWorsensMoreThanItImproves: true,
      headRetentionBelowNinetyPercent: true,
      tailPolicyPreservesRank: true,
      tailPolicyAddsNoTop1: true,
      pastQuestionsRare: true,
      replicationVerified: true,
    });
    expect(record.limitations).toEqual(POLARITY_LOCOMO_LIMITATIONS);
    expect(record.sources).toEqual(input().sources);
    expect(record.reference).toEqual(['reference']);
    expect(record.notes).toEqual(['note']);
    expect(record.config).toEqual(POLARITY_LOCOMO_CONFIG);
    expect(record.lineStats).toEqual({ lines: 20, datedLines: 20 });
    expect(record.source).toEqual(input().source);
  });

  it('flips each verdict when its own rows move the other way', () => {
    const noMove = buildMemoryPolarityLocomoGate(
      input({ rows: [row('a', 1, 'current', { before: 1, head: 1, tail: 1 })] }),
      SHA,
    );
    expect(noMove.verdicts).toMatchObject({
      datedParsingComplete: true,
      headPolicyLowersTop1: false,
      headPolicyLowersMrr: false,
      headPolicyWorsensMoreThanItImproves: false,
      headRetentionBelowNinetyPercent: false,
      tailPolicyPreservesRank: true,
      tailPolicyAddsNoTop1: true,
      replicationVerified: false,
    });

    const baselineZero = buildMemoryPolarityLocomoGate(
      input({ rows: [row('a', 1, 'current', { before: 0, head: 0, tail: 0 })] }),
      SHA,
    );
    expect(baselineZero.readings.baseline).toEqual({ top1: 0, top3: 0, mrr: 0, improved: 0, worsened: 0 });
    expect(baselineZero.verdicts.headRetentionBelowNinetyPercent).toBe(false);
    expect(baselineZero.verdicts.tailPolicyAddsNoTop1).toBe(true);

    const tailMoves = buildMemoryPolarityLocomoGate(
      input({ rows: [row('a', 1, 'current', { before: 1, head: 1, tail: 2 })] }),
      SHA,
    );
    expect(tailMoves.verdicts.tailPolicyPreservesRank).toBe(false);
    expect(tailMoves.verdicts.tailPolicyAddsNoTop1).toBe(false);
    expect(tailMoves.verdicts.replicationVerified).toBe(false);

    const headImproves = buildMemoryPolarityLocomoGate(
      input({ rows: [row('a', 1, 'current', { before: 2, head: 1, tail: 2 })] }),
      SHA,
    );
    expect(headImproves.readings.head).toEqual({ top1: 1, top3: 1, mrr: 1, improved: 1, worsened: 0 });
    expect(headImproves.verdicts.headPolicyWorsensMoreThanItImproves).toBe(false);
    expect(headImproves.verdicts.headPolicyLowersTop1).toBe(false);

    const pastHeavy = buildMemoryPolarityLocomoGate(
      input({ rows: [row('a', 1, 'past', { before: 1, head: 4, tail: 1 })] }),
      SHA,
    );
    expect(pastHeavy.readings.pastShare).toBe(1);
    expect(pastHeavy.verdicts.pastQuestionsRare).toBe(false);

    const tenRows = Array.from({ length: 10 }, (_, index) =>
      row(`r${String(index)}`, 1, 'current', { before: 1, head: index === 0 ? 2 : 1, tail: 1 }),
    );
    const retained = buildMemoryPolarityLocomoGate(input({ rows: tenRows }), SHA);
    expect(retained.readings.baseline.top1).toBe(10);
    expect(retained.readings.head.top1).toBe(9);
    expect(retained.verdicts.headRetentionBelowNinetyPercent).toBe(false);

    const undated = buildMemoryPolarityLocomoGate(input({ lineStats: { lines: 20, datedLines: 19 } }), SHA);
    expect(undated.verdicts.datedParsingComplete).toBe(false);

    const unframed = buildMemoryPolarityLocomoGate(
      input({
        rows: [row('a', 1, 'current', { before: 1, head: 4, tail: 1 }, { head: false, tail: true })],
      }),
      SHA,
    );
    expect(unframed.verdicts.bothPoliciesFrameEveryRow).toBe(false);
  });

  it('validates the input and rejects every malformed field', () => {
    const base = input();
    expect(validatePolarityLocomoInput(base, SHA)).toBe(base);
    expect(buildMemoryPolarityLocomoGate(input({ metric: 'custom@1' }), SHA).metric).toBe('custom@1');
    const expectInvalid = (
      mutate: (value: Record<string, unknown>) => unknown,
      pattern: RegExp,
    ): void => {
      const value = JSON.parse(JSON.stringify(base)) as Record<string, unknown>;
      mutate(value);
      expect(() => validatePolarityLocomoInput(value, SHA)).toThrow(pattern);
    };
    expect(() => validatePolarityLocomoInput(null, SHA)).toThrow(/input must be an object/);
    expectInvalid((v) => (v['schema'] = 'other'), /schema must be/);
    expectInvalid((v) => (v['metric'] = ''), /metric must be/);
    expectInvalid((v) => (v['metric'] = 5), /metric must be/);
    expectInvalid((v) => (v['source'] = null), /source must be an object/);
    expectInvalid((v) => ((v['source'] as Record<string, unknown>)['path'] = ''), /source.path/);
    expectInvalid((v) => ((v['source'] as Record<string, unknown>)['sha256'] = 'b'.repeat(64)), /source.sha256/);
    expectInvalid((v) => (v['config'] = null), /config must be an object/);
    expectInvalid((v) => ((v['config'] as Record<string, unknown>)['lane'] = 'locomo'), /config.lane/);
    expectInvalid((v) => ((v['config'] as Record<string, unknown>)['arm'] = ''), /config.arm/);
    expectInvalid((v) => ((v['config'] as Record<string, unknown>)['headLines'] = 2), /config.headLines/);
    expectInvalid((v) => (v['lineStats'] = null), /lineStats must be an object/);
    expectInvalid((v) => ((v['lineStats'] as Record<string, unknown>)['lines'] = 0), /lineStats.lines/);
    expectInvalid((v) => ((v['lineStats'] as Record<string, unknown>)['lines'] = 1.5), /lineStats.lines/);
    expectInvalid((v) => ((v['lineStats'] as Record<string, unknown>)['datedLines'] = -1), /datedLines/);
    expectInvalid(
      (v) => ((v['lineStats'] as Record<string, unknown>)['datedLines'] = 21),
      /cannot exceed/,
    );
    expectInvalid((v) => (v['sources'] = []), /sources must carry one entry/);
    expectInvalid((v) => (v['sources'] = [{}, {}]), /sources must carry one entry/);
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
      (v) => ((v['rows'] as Record<string, unknown>[])[0]!['polarity'] = 'now'),
      /polarity must be past or current/,
    );
    expectInvalid(
      (v) => ((v['rows'] as Record<string, unknown>[])[0]!['correct'] = 'yes'),
      /correct must be a boolean/,
    );
    expectInvalid(
      (v) => ((v['rows'] as Record<string, unknown>[])[0]!['rankBefore'] = -1),
      /rankBefore/,
    );
    expectInvalid(
      (v) => ((v['rows'] as Record<string, unknown>[])[0]!['rankAfterHead'] = 1.5),
      /rankAfterHead/,
    );
    expectInvalid(
      (v) => ((v['rows'] as Record<string, unknown>[])[0]!['rankAfterTail'] = '1'),
      /rankAfterTail/,
    );
    expectInvalid(
      (v) => ((v['rows'] as Record<string, unknown>[])[0]!['framedHead'] = 'yes'),
      /framedHead must be a boolean/,
    );
    expectInvalid(
      (v) => ((v['rows'] as Record<string, unknown>[])[0]!['framedTail'] = 1),
      /framedTail must be a boolean/,
    );
    expectInvalid((v) => (v['reference'] = 'x'), /reference must be a list/);
    expectInvalid((v) => (v['notes'] = [1]), /notes must be a list/);
  });

  it('recomputes byte for byte and refuses a drifted record', () => {
    const record = buildMemoryPolarityLocomoGate(input(), SHA);
    expect(() => checkMemoryPolarityLocomoGate(record, input(), SHA)).not.toThrow();
    expect(() =>
      checkMemoryPolarityLocomoGate(
        { ...record, metric: 'drifted' } as typeof record,
        input(),
        SHA,
      ),
    ).toThrow(/does not recompute/);
    expect(() =>
      checkMemoryPolarityLocomoGate(null as unknown as typeof record, input(), SHA),
    ).toThrow(/schema mismatch/);
    expect(() =>
      checkMemoryPolarityLocomoGate({ ...record, schema: 'other' } as typeof record, input(), SHA),
    ).toThrow(/schema mismatch/);
    expect(() => validatePolarityLocomoInput(input(), 'b'.repeat(64))).toThrow(/source\.sha256/);
  });

  it('prints the reading lines and derives a source record', () => {
    const record = buildMemoryPolarityLocomoGate(input(), SHA);
    const lines = memoryPolarityLocomoLines(record);
    expect(lines).toHaveLength(10);
    expect(lines[0]).toContain('rows=4');
    expect(lines[1]).toContain('policy=baseline top1=2 top3=4 mrr=0.7083');
    expect(lines[2]).toContain('policy=head top1=1 top3=2 mrr=0.5000 improved=1 worsened=2');
    expect(lines[3]).toContain('policy=tail top1=2 top3=4 mrr=0.7083');
    expect(lines[4]).toContain('category=1 n=2');
    expect(lines[9]).toContain('replicationVerified=true');
    expect(locomoPolaritySourceOf('fixture.json', 'bytes')).toEqual({
      path: 'fixture.json',
      sha256: sha256Hex('bytes'),
    });
  });

  it('replays head and tail policies on a rendered LoCoMo pack', () => {
    const rendered = [
      'Session notes',
      '- [D1:1 @ 1:56 pm on 8 May, 2023] Caroline: I live under the blue house',
      '- [D2:1 @ 2:00 pm on 9 June, 2023] Caroline: I moved to the green house',
      '- [D3:1 @ 1:00 pm on 10 July, 2023] Melanie: unrelated lunch note',
    ].join('\n');
    const current = locomoRanks(rendered, 'Where does Caroline live?', 'green house');
    expect(current).toEqual({
      lines: 4,
      datedLines: 3,
      rankBefore: 2,
      rankAfterHead: 1,
      rankAfterTail: 2,
      framedHead: true,
      framedTail: true,
      polarity: 'current',
    });
    const past = locomoRanks(rendered, 'Where did Caroline live before?', 'green house');
    expect(past.polarity).toBe('past');
    expect(past.rankAfterHead).toBe(2);
    const policies = locomoReadPolicies(rendered, 'Where does Caroline live?');
    expect(policies.head).toContain('Time frame: the question asks about the current state.');
    expect(policies.tail).toContain('Notes above');
    expect(policies.tail.startsWith(rendered)).toBe(true);
    const plain = locomoRanks('no dated rows here', 'Where?', 'gold');
    expect(plain).toMatchObject({
      lines: 1,
      datedLines: 0,
      rankBefore: 0,
      rankAfterHead: 0,
      rankAfterTail: 0,
      framedHead: false,
      framedTail: false,
    });
  });
});
