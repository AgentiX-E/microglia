import { describe, expect, it } from 'vitest';
import {
  ABSTENTION_SIGNALS,
  LME_ABSTENTION_FIXTURE_SCHEMA,
  LME_ABSTENTION_GATE,
  LME_ABSTENTION_LIMITATIONS,
  LME_ABSTENTION_METRIC,
  LME_ABSTENTION_SCHEMA,
  abstentionSignalLines,
  buildAbstentionSignalRecord,
  checkAbstentionSignals,
  deriveAbstentionSignals,
  packSignalFeatures,
  replayAbstentionSignals,
  signalTokens,
  type AbstentionRow,
  type AbstentionSignalRecord,
  type AbstentionSignalsFixture,
} from '../longmemeval-abstention-signals.js';

const PROVENANCE = {
  record: 'eval/results/poc-memory-lane-full-lme-window-budget48k-r500.json',
  recordSha256: 'a'.repeat(64),
  ledger: 'eval/fixtures/longmemeval-residual-ledger.json',
  ledgerSha256: 'b'.repeat(64),
};

function row(
  id: string,
  reason: string,
  correct: boolean,
  coverageBp: number,
  maxLineBp = 5000,
  keyCoverageBp = 5000,
  support = 2,
  packChars = 1000,
): AbstentionRow {
  return { id, reason, correct, tokens: 4, coverageBp, maxLineBp, keyCoverageBp, support, packChars };
}

function fixtureOf(rows: readonly AbstentionRow[]): AbstentionSignalsFixture {
  return { schema: LME_ABSTENTION_FIXTURE_SCHEMA, source: { ...PROVENANCE }, tasks: rows.length, rows };
}

describe('free pack-overlap features', () => {
  it('tokenizes content words, drops stopwords and light-stems', () => {
    expect(signalTokens('The user has been reading books and plans to visit Lisbon!')).toEqual([
      'user',
      'been',
      'read',
      'book',
      'plan',
      'visit',
      'lisbon',
    ]);
    expect(signalTokens('café — 3 model kits')).toEqual(['cafe', 'model', 'kit']);
    expect(signalTokens('   ')).toEqual([]);
    expect(signalTokens('a an of to')).toEqual([]);
  });

  it('measures coverage, best line, key-token coverage and support of one pack', () => {
    const pack = [
      '- [2023-05-10] (s1) user: I bought 3 model kits in Lisbon.',
      '- [2023-05-11] (s2) user: I moved to Porto.',
    ].join('\n');
    const features = packSignalFeatures('How many model kits did I buy in Lisbon?', pack);
    expect(features.tokens).toBe(6);
    expect(features.coverageBp).toBe(5000);
    expect(features.maxLineBp).toBe(5000);
    expect(features.support).toBe(3);
    // key tokens: "How" and "Lisbon"; the pack carries the Lisbon note but not the word "how".
    expect(features.keyCoverageBp).toBe(5000);
  });

  it('reports an empty pack, an empty question and a question with no key tokens', () => {
    expect(packSignalFeatures('', '')).toEqual({
      tokens: 0,
      coverageBp: 0,
      maxLineBp: 0,
      keyCoverageBp: 10000,
      support: 0,
    });
    const noKey = packSignalFeatures('how many model kits did i buy', '- model kits');
    expect(noKey.keyCoverageBp).toBe(10000);
    expect(noKey.coverageBp).toBe(4000);
    const missingKey = packSignalFeatures('Did I visit Lisbon?', '- I bought a car');
    expect(missingKey.keyCoverageBp).toBe(0);
    expect(missingKey.coverageBp).toBe(0);
  });
});

describe('derivation from the claimed record', () => {
  const record = {
    items: [
      { id: 'q1', correct: true, pack: { rendered: '- [2023-05-10] user: I bought 3 model kits.' } },
      { id: 'q2', correct: false, pack: { rendered: '- [2023-05-11] user: I like model kits.' } },
    ],
  };
  const ledger = { rows: [{ id: 'q1', reason: 'answerable' }, { id: 'q2', reason: 'abstention' }] };
  const fixtureText = [
    { question_id: 'q1', question: 'How many model kits did I buy?' },
    { question_id: 'q2', question: 'How many model kits do I own?' },
  ];

  it('derives one feature row per claimed item in record order', () => {
    const derived = deriveAbstentionSignals(record, ledger, fixtureText, PROVENANCE);
    expect(derived.schema).toBe(LME_ABSTENTION_FIXTURE_SCHEMA);
    expect(derived.tasks).toBe(2);
    expect(derived.source).toEqual(PROVENANCE);
    expect(derived.rows[0]).toMatchObject({ id: 'q1', reason: 'answerable', correct: true });
    expect(derived.rows[0]?.packChars).toBe('- [2023-05-10] user: I bought 3 model kits.'.length);
    expect(derived.rows[1]).toMatchObject({ id: 'q2', reason: 'abstention', correct: false });
    expect(derived.rows[1]?.coverageBp).toBeGreaterThan(0);
    expect(checkAbstentionSignals(JSON.parse(JSON.stringify(derived)) as unknown)).toEqual(derived);
  });

  it('refuses a record, ledger or fixture that lacks its fields', () => {
    expect(() => deriveAbstentionSignals(null, ledger, fixtureText, PROVENANCE)).toThrow(
      'record must carry an items array',
    );
    expect(() => deriveAbstentionSignals({}, ledger, fixtureText, PROVENANCE)).toThrow(
      'record must carry an items array',
    );
    expect(() => deriveAbstentionSignals(record, null, fixtureText, PROVENANCE)).toThrow(
      'ledger must carry a rows array',
    );
    expect(() => deriveAbstentionSignals(record, {}, fixtureText, PROVENANCE)).toThrow(
      'ledger must carry a rows array',
    );
    expect(() => deriveAbstentionSignals(record, ledger, {}, PROVENANCE)).toThrow(
      'must be an array of questions',
    );
    expect(() => deriveAbstentionSignals(record, { rows: [1] }, fixtureText, PROVENANCE)).toThrow(
      'ledger row must carry an id and a reason',
    );
    expect(() => deriveAbstentionSignals(record, { rows: [{ id: 1, reason: 'x' }] }, fixtureText, PROVENANCE)).toThrow(
      'ledger row must carry an id and a reason',
    );
    expect(() => deriveAbstentionSignals(record, { rows: [{ id: 'q1' }] }, fixtureText, PROVENANCE)).toThrow(
      'ledger row must carry an id and a reason',
    );
    expect(() => deriveAbstentionSignals(record, ledger, [1], PROVENANCE)).toThrow(
      'fixture entry must carry a question_id and a question',
    );
    expect(() => deriveAbstentionSignals(record, ledger, [{ question_id: 1 }], PROVENANCE)).toThrow(
      'fixture entry must carry a question_id and a question',
    );
    expect(() => deriveAbstentionSignals(record, ledger, [{ question_id: 'q1' }], PROVENANCE)).toThrow(
      'fixture entry must carry a question_id and a question',
    );
    expect(() => deriveAbstentionSignals({ items: [1] }, ledger, fixtureText, PROVENANCE)).toThrow(
      'item must carry an id and a correct flag',
    );
    expect(() => deriveAbstentionSignals({ items: [{ id: 1, correct: true }] }, ledger, fixtureText, PROVENANCE)).toThrow(
      'item must carry an id and a correct flag',
    );
    expect(() => deriveAbstentionSignals({ items: [{ id: 'q1', correct: 'yes' }] }, ledger, fixtureText, PROVENANCE)).toThrow(
      'item must carry an id and a correct flag',
    );
    expect(() => deriveAbstentionSignals({ items: [{ id: 'q1', correct: true }] }, ledger, fixtureText, PROVENANCE)).toThrow(
      'q1 carries no rendered pack',
    );
    expect(() =>
      deriveAbstentionSignals({ items: [{ id: 'q1', correct: true, pack: {} }] }, ledger, fixtureText, PROVENANCE),
    ).toThrow('q1 carries no rendered pack');
    expect(() =>
      deriveAbstentionSignals(
        { items: [{ id: 'q9', correct: true, pack: { rendered: '- x' } }] },
        ledger,
        fixtureText,
        PROVENANCE,
      ),
    ).toThrow('q9 has no residual ledger reason');
    expect(() =>
      deriveAbstentionSignals(
        { items: [{ id: 'q2', correct: true, pack: { rendered: '- x' } }] },
        ledger,
        [{ question_id: 'q1', question: 'q' }],
        PROVENANCE,
      ),
    ).toThrow('q2 has no question in the fixture');
  });
});

describe('fixture validation', () => {
  const good = fixtureOf([row('a', 'answerable', true, 5000)]);

  it('accepts a well-formed fixture and refuses each damaged field', () => {
    expect(checkAbstentionSignals(JSON.parse(JSON.stringify(good)) as unknown)).toEqual(good);
    expect(() => checkAbstentionSignals(null)).toThrow('fixture must be an object');
    expect(() => checkAbstentionSignals({ ...good, schema: 'x' })).toThrow('schema must be');
    expect(() => checkAbstentionSignals({ ...good, source: null })).toThrow('source must name record');
    expect(() => checkAbstentionSignals({ ...good, source: { ...PROVENANCE, record: 1 } })).toThrow('source must name record');
    expect(() => checkAbstentionSignals({ ...good, source: { ...PROVENANCE, recordSha256: 1 } })).toThrow('source must name record');
    expect(() => checkAbstentionSignals({ ...good, source: { ...PROVENANCE, ledger: 1 } })).toThrow('source must name record');
    expect(() => checkAbstentionSignals({ ...good, source: { ...PROVENANCE, ledgerSha256: 1 } })).toThrow('source must name record');
    expect(() => checkAbstentionSignals({ ...good, rows: 'x' })).toThrow('rows must be a non-empty array');
    expect(() => checkAbstentionSignals({ ...good, rows: [] })).toThrow('rows must be a non-empty array');
    expect(() => checkAbstentionSignals({ ...good, rows: [1] })).toThrow('missing or mistyped field');
    for (const field of ['id', 'reason', 'correct', 'tokens', 'coverageBp', 'maxLineBp', 'keyCoverageBp', 'support', 'packChars']) {
      const bad: Record<string, unknown> = { ...good.rows[0] };
      bad[field] = field === 'correct' ? 'yes' : field === 'id' || field === 'reason' ? 7 : 1.5;
      expect(() => checkAbstentionSignals({ ...good, rows: [bad] }), field).toThrow('missing or mistyped field');
    }
    expect(() => checkAbstentionSignals({ ...good, rows: [{ ...good.rows[0], coverageBp: -1 }] })).toThrow('out-of-range value');
    expect(() => checkAbstentionSignals({ ...good, rows: [{ ...good.rows[0], maxLineBp: 10001 }] })).toThrow('out-of-range value');
    expect(() => checkAbstentionSignals({ ...good, rows: [{ ...good.rows[0], keyCoverageBp: -1 }] })).toThrow('out-of-range value');
    expect(() => checkAbstentionSignals({ ...good, rows: [{ ...good.rows[0], tokens: -1 }] })).toThrow('out-of-range value');
    expect(() => checkAbstentionSignals({ ...good, rows: [{ ...good.rows[0], support: -1 }] })).toThrow('out-of-range value');
    expect(() => checkAbstentionSignals({ ...good, rows: [{ ...good.rows[0], packChars: -1 }] })).toThrow('out-of-range value');
    expect(() => checkAbstentionSignals({ ...good, tasks: 2 })).toThrow('tasks must equal its row count');
  });
});

describe('signal ledger record', () => {
  it('sweeps every cutoff and keeps the earliest best-net cutoff per signal', () => {
    const fixture = fixtureOf([
      row('m1', 'abstention', false, 1000),
      row('c1', 'answerable', true, 1000),
      row('c2', 'answerable', true, 9000),
    ]);
    const record = buildAbstentionSignalRecord(fixture, PROVENANCE);
    expect(record.schema).toBe(LME_ABSTENTION_SCHEMA);
    expect(record.metric).toBe(LME_ABSTENTION_METRIC);
    expect(record.source).toEqual(PROVENANCE);
    expect(record.dataset).toEqual({
      tasks: 3,
      correct: 2,
      targets: 1,
      byReason: { abstention: 1, answerable: 2 },
    });
    expect(record.signals.map((signal) => signal.name)).toEqual([...ABSTENTION_SIGNALS]);
    const coverage = record.signals[0]!;
    expect(coverage).toMatchObject({ cutoff: 1000, fired: 2, gains: 1, losses: 1, net: 0, projectedDeltaPp: 0 });
    expect(record.verdict.cleared).toBe(false);
    expect(record.verdict.bestSignal).toBe('coverage');
    expect(record.verdict.dispatchRecommended).toBe(false);
    expect(record.verdict.reason).toContain('no free pack-overlap signal clears the 8-recovery gate');
    expect(record.limitations).toEqual(LME_ABSTENTION_LIMITATIONS);
  });

  it('moves to a later cutoff only when the net improves', () => {
    const fixture = fixtureOf([
      row('c1', 'answerable', true, 1000),
      row('m1', 'abstention', false, 2000),
    ]);
    const record = buildAbstentionSignalRecord(fixture, PROVENANCE);
    expect(record.signals[0]).toMatchObject({
      name: 'coverage',
      cutoff: 2000,
      fired: 2,
      gains: 1,
      losses: 1,
      net: 0,
    });
  });

  it('names a later signal when it strictly beats coverage and counts preference misses as targets', () => {
    const fixture = fixtureOf([
      row('m1', 'preference', false, 5000, 5000, 5000, 1),
      row('m2', 'abstention', false, 5000, 5000, 5000, 1),
      row('c1', 'answerable', true, 5000, 5000, 5000, 5),
      row('c2', 'tokenless', true, 5000, 5000, 5000, 5),
    ]);
    const record = buildAbstentionSignalRecord(fixture, PROVENANCE);
    // coverage fires all four rows at its only cutoff: 2 gains, 2 losses, net 0.
    expect(record.signals[0]).toMatchObject({ name: 'coverage', fired: 4, net: 0 });
    expect(record.verdict.bestSignal).toBe('support');
    expect(record.verdict.bestNet).toBe(2);
    expect(record.verdict.cleared).toBe(false);
    expect(record.verdict.reason).toContain('best support nets 2');
  });

  it('clears the gate when a free signal nets eight recoveries without a loss', () => {
    const misses = Array.from({ length: LME_ABSTENTION_GATE }, (_, index) =>
      row(`m${String(index)}`, 'abstention', false, 1000),
    );
    const record = buildAbstentionSignalRecord(
      fixtureOf([...misses, row('c1', 'answerable', true, 9000)]),
      PROVENANCE,
    );
    expect(record.verdict.cleared).toBe(true);
    expect(record.verdict.bestNet).toBe(LME_ABSTENTION_GATE);
    expect(record.verdict.reason).toContain('clearing the 8-recovery gate at +1.60 pp projected');
  });

  it('refuses a fixture of the wrong schema and replays a record against its source', () => {
    const fixture = fixtureOf([row('a', 'answerable', true, 5000)]);
    expect(() =>
      buildAbstentionSignalRecord({ ...fixture, schema: 'x' as typeof fixture.schema }, PROVENANCE),
    ).toThrow('schema mismatch');
    const record = buildAbstentionSignalRecord(fixture, PROVENANCE);
    expect(JSON.stringify(replayAbstentionSignals(record, fixture))).toBe(JSON.stringify(record));
    expect(() =>
      replayAbstentionSignals({ ...record, schema: 'x' as typeof record.schema }, fixture),
    ).toThrow('record schema mismatch');
    expect(() =>
      replayAbstentionSignals({ ...record, metric: 'x' as typeof record.metric }, fixture),
    ).toThrow('record metric mismatch');
    expect(() =>
      replayAbstentionSignals(
        { ...record, source: { ...record.source, recordSha256: 'c'.repeat(64) } },
        fixture,
      ),
    ).toThrow('derived from a different record');
    const tampered: AbstentionSignalRecord = {
      ...record,
      verdict: { ...record.verdict, bestNet: 99 },
    };
    expect(JSON.stringify(replayAbstentionSignals(tampered, fixture))).not.toBe(JSON.stringify(tampered));
  });

  it('prints one readback line per signal plus the dataset and the verdict', () => {
    const record = buildAbstentionSignalRecord(
      fixtureOf([row('m1', 'abstention', false, 1000), row('c1', 'answerable', true, 9000)]),
      PROVENANCE,
    );
    const lines = abstentionSignalLines(record);
    expect(lines).toHaveLength(2 + ABSTENTION_SIGNALS.length + 2);
    expect(lines[1]).toContain('tasks=2 correct=1 targets=1');
    expect(lines[1]).toContain('abstention:1,answerable:1');
    expect(lines[2]).toContain('signal coverage cutoff=1000');
    expect(lines.at(-1)).toContain('no free pack-overlap signal');
  });
});
