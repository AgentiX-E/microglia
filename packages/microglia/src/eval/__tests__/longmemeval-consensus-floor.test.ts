import { describe, expect, it } from 'vitest';
import {
  LME_CONSENSUS_CLAIMED,
  LME_CONSENSUS_FIXTURE_SCHEMA,
  LME_CONSENSUS_LIMITATIONS,
  LME_CONSENSUS_METRIC,
  LME_CONSENSUS_SCHEMA,
  buildConsensusFloorRecord,
  checkConsensusFloor,
  consensusFloorLines,
  deriveConsensusFloor,
  replayConsensusFloor,
  type ConsensusArmInput,
  type ConsensusFixture,
  type ConsensusRecord,
  type ConsensusRow,
} from '../longmemeval-consensus-floor.js';

const LEDGER_PATH = { ledger: 'eval/fixtures/longmemeval-residual-ledger.json', ledgerSha256: 'c'.repeat(64) };

const ARM_SOURCES = [
  { id: 'sibling', arm: 'cortex-notes-window-stem-time', record: 'eval/results/a.json', sha256: '1'.repeat(64) },
  { id: LME_CONSENSUS_CLAIMED, arm: 'cortex-notes-window-stem-time-budget48k', record: 'eval/results/b.json', sha256: '2'.repeat(64) },
];

function armInput(id: string, items: readonly { id: string; correct: boolean }[]): ConsensusArmInput {
  const source = ARM_SOURCES.find((arm) => arm.id === id)!;
  return { ...source, parsed: { items } };
}

function ledgerRow(id: string, extra: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id,
    type: 'multi-session',
    reason: 'answerable',
    treatment: { taskClass: 'full' },
    ...extra,
  };
}

function fixtureOf(rows: readonly ConsensusRow[]): ConsensusFixture {
  return {
    schema: LME_CONSENSUS_FIXTURE_SCHEMA,
    source: { ...LEDGER_PATH, arms: ARM_SOURCES },
    tasks: rows.length,
    rows,
  };
}

function row(id: string, correct: readonly boolean[], extra: Partial<ConsensusRow> = {}): ConsensusRow {
  return { id, type: 'multi-session', reason: 'answerable', taskClass: 'full', correct, ...extra };
}

describe('derivation from the committed records and ledger', () => {
  const arms = [
    armInput('sibling', [
      { id: 'q1', correct: true },
      { id: 'q2', correct: false },
    ]),
    armInput(LME_CONSENSUS_CLAIMED, [
      { id: 'q1', correct: true },
      { id: 'q2', correct: true },
    ]),
  ];
  const ledger = { rows: [ledgerRow('q1'), ledgerRow('q2', { reason: 'abstention', treatment: { taskClass: 'truncated' } })] };

  it('derives one row per ledger task with its per-arm correctness vector', () => {
    const derived = deriveConsensusFloor(arms, ledger, LEDGER_PATH);
    expect(derived.schema).toBe(LME_CONSENSUS_FIXTURE_SCHEMA);
    expect(derived.tasks).toBe(2);
    expect(derived.source).toEqual({ ...LEDGER_PATH, arms: ARM_SOURCES });
    expect(derived.rows).toEqual([
      row('q1', [true, true]),
      row('q2', [false, true], { reason: 'abstention', taskClass: 'truncated' }),
    ]);
    expect(checkConsensusFloor(JSON.parse(JSON.stringify(derived)) as unknown)).toEqual(derived);
  });

  it('refuses an empty family or a ledger without rows', () => {
    expect(() => deriveConsensusFloor([], ledger, LEDGER_PATH)).toThrow('at least one arm record');
    expect(() => deriveConsensusFloor(arms, null, LEDGER_PATH)).toThrow('residual ledger must carry a rows array');
    expect(() => deriveConsensusFloor(arms, {}, LEDGER_PATH)).toThrow('residual ledger must carry a rows array');
  });

  it('refuses an arm record that lacks an items array or carries a damaged item', () => {
    expect(() =>
      deriveConsensusFloor([{ ...ARM_SOURCES[0]!, sha256: 'x', parsed: null }, arms[1]!], ledger, LEDGER_PATH),
    ).toThrow('arm record must carry an items array');
    expect(() =>
      deriveConsensusFloor([{ ...ARM_SOURCES[0]!, sha256: 'x', parsed: {} }, arms[1]!], ledger, LEDGER_PATH),
    ).toThrow('arm record must carry an items array');
    expect(() =>
      deriveConsensusFloor([{ ...ARM_SOURCES[0]!, sha256: 'x', parsed: { items: [1] } }, arms[1]!], ledger, LEDGER_PATH),
    ).toThrow('arm record item must carry an id and a correct flag');
    expect(() =>
      deriveConsensusFloor(
        [{ ...ARM_SOURCES[0]!, sha256: 'x', parsed: { items: [{ id: 1, correct: true }] } }, arms[1]!],
        ledger,
        LEDGER_PATH,
      ),
    ).toThrow('arm record item must carry an id and a correct flag');
    expect(() =>
      deriveConsensusFloor(
        [{ ...ARM_SOURCES[0]!, sha256: 'x', parsed: { items: [{ id: 'q1', correct: 'yes' }] } }, arms[1]!],
        ledger,
        LEDGER_PATH,
      ),
    ).toThrow('arm record item must carry an id and a correct flag');
    expect(() =>
      deriveConsensusFloor(
        [
          {
            ...ARM_SOURCES[0]!,
            sha256: 'x',
            parsed: { items: [{ id: 'q1', correct: true }, { id: 'q1', correct: false }] },
          },
          arms[1]!,
        ],
        ledger,
        LEDGER_PATH,
      ),
    ).toThrow('arm record carries a duplicate task id');
  });

  it('refuses a family without the claimed arm and a ledger row that lacks a class', () => {
    expect(() => deriveConsensusFloor([arms[0]!], ledger, LEDGER_PATH)).toThrow('needs the claimed 48k arm');
    const damaged = [
      ledgerRow('q1'),
      ledgerRow('q2', { treatment: {} }),
      ledgerRow('q3'),
    ];
    expect(() => deriveConsensusFloor(arms, { rows: damaged }, LEDGER_PATH)).toThrow(
      'residual ledger row must carry id, type, reason and treatment class',
    );
    const cases: [unknown][] = [
      [null],
      [{ id: 1 }],
      [{ id: 'q1', type: 1 }],
      [{ id: 'q1', type: 't', reason: 1 }],
      [{ id: 'q1', type: 't', reason: 'r', treatment: null }],
      [{ id: 'q1', type: 't', reason: 'r', treatment: { taskClass: 1 } }],
    ];
    for (const [entry] of cases) {
      expect(() => deriveConsensusFloor(arms, { rows: [entry] }, LEDGER_PATH)).toThrow(
        'residual ledger row must carry id, type, reason and treatment class',
      );
    }
  });

  it('refuses a duplicated ledger task and a ledger task missing from an arm', () => {
    expect(() =>
      deriveConsensusFloor(arms, { rows: [ledgerRow('q1'), ledgerRow('q1')] }, LEDGER_PATH),
    ).toThrow('residual ledger carries a duplicate task id');
    expect(() => deriveConsensusFloor(arms, { rows: [ledgerRow('q3')] }, LEDGER_PATH)).toThrow(
      'the claimed arm record is missing a ledger task',
    );
    const siblingShort = [
      armInput('sibling', [{ id: 'q1', correct: true }]),
      arms[1]!,
    ];
    expect(() =>
      deriveConsensusFloor(
        siblingShort,
        {
          rows: [
            ledgerRow('q1'),
            ledgerRow('q2'),
          ],
        },
        LEDGER_PATH,
      ),
    ).toThrow('an arm record is missing a ledger task');
  });
});

describe('fixture validation', () => {
  const good = fixtureOf([row('q1', [true, false])]);

  it('accepts a well-formed fixture and refuses each damaged field', () => {
    expect(checkConsensusFloor(JSON.parse(JSON.stringify(good)) as unknown)).toEqual(good);
    expect(() => checkConsensusFloor(null)).toThrow('fixture must be an object');
    expect(() => checkConsensusFloor({ ...good, schema: 'x' })).toThrow('schema must be');
    expect(() => checkConsensusFloor({ ...good, source: null })).toThrow('source must name a ledger');
    expect(() => checkConsensusFloor({ ...good, source: { ...good.source, ledger: 1 } })).toThrow('source must name a ledger');
    expect(() => checkConsensusFloor({ ...good, source: { ...good.source, ledgerSha256: 1 } })).toThrow(
      'source must name a ledger',
    );
    expect(() => checkConsensusFloor({ ...good, source: { ...good.source, arms: 'x' } })).toThrow(
      'source must name a ledger',
    );
    expect(() => checkConsensusFloor({ ...good, source: { ...good.source, arms: [] } })).toThrow(
      'source must name a ledger',
    );
    expect(() => checkConsensusFloor({ ...good, source: { ...good.source, arms: [1] } })).toThrow(
      'arm must carry id, arm, record and sha256',
    );
    for (const field of ['id', 'arm', 'record', 'sha256']) {
      const arms = [{ ...ARM_SOURCES[0]!, [field]: 1 }, ARM_SOURCES[1]!];
      expect(() => checkConsensusFloor({ ...good, source: { ...good.source, arms } })).toThrow(
        'arm must carry id, arm, record and sha256',
      );
    }
    expect(() => checkConsensusFloor({ ...good, rows: 'x' })).toThrow('rows must be a non-empty array');
    expect(() => checkConsensusFloor({ ...good, rows: [] })).toThrow('rows must be a non-empty array');
    expect(() => checkConsensusFloor({ ...good, rows: [1] })).toThrow('missing or mistyped field');
    for (const field of ['id', 'type', 'reason', 'taskClass']) {
      expect(() => checkConsensusFloor({ ...good, rows: [{ ...good.rows[0]!, [field]: 1 }] })).toThrow(
        'missing or mistyped field',
      );
    }
    expect(() => checkConsensusFloor({ ...good, rows: [{ ...good.rows[0]!, correct: 'x' }] })).toThrow(
      'missing or mistyped field',
    );
    expect(() => checkConsensusFloor({ ...good, rows: [{ ...good.rows[0]!, correct: [true] }] })).toThrow(
      'missing or mistyped field',
    );
    expect(() => checkConsensusFloor({ ...good, rows: [{ ...good.rows[0]!, correct: [true, 'x'] }] })).toThrow(
      'missing or mistyped field',
    );
    expect(() => checkConsensusFloor({ ...good, tasks: 2 })).toThrow('tasks must equal its row count');
  });
});

describe('the ledger record', () => {
  const fixture = fixtureOf([
    row('q1', [true, true]), // both arms solve
    row('q2', [true, false], { taskClass: 'truncated', reason: 'answerable' }), // sibling only
    row('q3', [false, true], { taskClass: 'numeric', reason: 'tokenless' }), // claimed only
    row('q4', [false, false], { taskClass: 'unscored', reason: 'abstention' }), // neither arm
    row('q5', [false, true], { taskClass: 'full', reason: 'preference' }),
  ]);

  it('computes the oracle, the floor, the split and the per-arm summaries', () => {
    const record = buildConsensusFloorRecord(fixture);
    expect(record.schema).toBe(LME_CONSENSUS_SCHEMA);
    expect(record.metric).toBe(LME_CONSENSUS_METRIC);
    expect(record.dataset).toEqual({
      tasks: 5,
      arms: 2,
      claimed: { id: LME_CONSENSUS_CLAIMED, arm: ARM_SOURCES[1]!.arm, correct: 3, accuracyPp: 60 },
    });
    expect(record.stability).toEqual({
      union: 4,
      unionPp: 80,
      floor: 1,
      floorPp: 20,
      solvedByAll: 1,
      histogram: [
        { solvedBy: 0, tasks: 1 },
        { solvedBy: 1, tasks: 3 },
        { solvedBy: 2, tasks: 1 },
      ],
    });
    expect(record.claimed).toEqual({
      misses: 2,
      structural: 1,
      flippable: 1,
      flippablePp: 20,
      hitsSolvedByAll: 1,
    });
    expect(record.split).toEqual({
      structural: { byClass: { unscored: 1 }, byReason: { abstention: 1 } },
      flippable: { byClass: { truncated: 1 }, byReason: { answerable: 1 } },
    });
    expect(record.family).toEqual([
      { id: 'sibling', arm: ARM_SOURCES[0]!.arm, correct: 2, accuracyPp: 40, missedUnion: 2, uniqueHits: 1 },
      {
        id: LME_CONSENSUS_CLAIMED,
        arm: ARM_SOURCES[1]!.arm,
        correct: 3,
        accuracyPp: 60,
        missedUnion: 1,
        uniqueHits: 2,
      },
    ]);
    expect(record.verdict).toMatchObject({
      floorGate: 30,
      flippableGate: 8,
      oracleGatePp: 95,
      floorHolds: false,
      flippableHolds: false,
      oracleBelowGate: true,
      dispatchRecommended: false,
    });
    expect(record.verdict.reason).toContain('no committed arm solves 1 of 5 tasks (20.00 pp)');
    expect(record.limitations).toEqual(LME_CONSENSUS_LIMITATIONS);
  });

  it('handles an empty row list without dividing by zero', () => {
    const record = buildConsensusFloorRecord(fixtureOf([]));
    expect(record.stability.unionPp).toBe(0);
    expect(record.claimed.flippablePp).toBe(0);
    expect(record.stability.histogram).toEqual([]);
    expect(record.dataset.claimed.accuracyPp).toBe(0);
  });

  it('refuses a fixture with a drifted schema or without the claimed arm', () => {
    expect(() =>
      buildConsensusFloorRecord({ ...fixture, schema: 'x' as typeof LME_CONSENSUS_FIXTURE_SCHEMA }),
    ).toThrow('fixture schema mismatch');
    const noClaimed = {
      ...fixture,
      source: { ...fixture.source, arms: [ARM_SOURCES[0]!] },
      rows: [row('q1', [true])],
    };
    expect(() => buildConsensusFloorRecord(noClaimed)).toThrow('has no claimed arm');
  });

  it('replays the record from the fixture and refuses a moved provenance', () => {
    const record = buildConsensusFloorRecord(fixture);
    expect(replayConsensusFloor(record, fixture)).toEqual(record);
    expect(() => replayConsensusFloor({ ...record, schema: 'x' as typeof LME_CONSENSUS_SCHEMA }, fixture)).toThrow(
      'record schema mismatch',
    );
    expect(() => replayConsensusFloor({ ...record, metric: 'x' as typeof LME_CONSENSUS_METRIC }, fixture)).toThrow(
      'record metric mismatch',
    );
    const otherFixture = fixtureOf(fixture.rows);
    const moved = { ...otherFixture, source: { ...otherFixture.source, ledgerSha256: 'd'.repeat(64) } };
    expect(() => replayConsensusFloor(record, moved)).toThrow('derived from a different ledger');
  });
});

describe('readback lines', () => {
  it('prints one line per stability figure, split, arm and verdict', () => {
    const record = buildConsensusFloorRecord(
      fixtureOf([
        row('q1', [true, true]),
        row('q2', [true, false], { taskClass: 'truncated', reason: 'answerable' }),
        row('q3', [false, true], { taskClass: 'numeric', reason: 'tokenless' }),
      ]),
    );
    const lines = consensusFloorLines(record);
    expect(lines[0]).toContain('record=arm-family');
    expect(lines.some((line) => line.includes('stability union=3 (100.00 pp) floor=0 (0.00 pp)'))).toBe(true);
    expect(lines.some((line) => line.includes('histogram 1:2,2:1'))).toBe(true);
    expect(lines.some((line) => line.includes('claimed misses=1 structural=0 flippable=1 (33.33 pp)'))).toBe(true);
    expect(lines.some((line) => line.includes('structural byClass  byReason '))).toBe(true);
    expect(lines.some((line) => line.includes('flippable byClass truncated:1 byReason answerable:1'))).toBe(true);
    expect(lines.filter((line) => line.includes('] arm ')).length).toBe(2);
    expect(lines.some((line) => line.includes('verdict floorGate=30 floorHolds=false'))).toBe(true);
    expect(lines.some((line) => line.includes('dispatchRecommended=false'))).toBe(true);
    expect(lines[lines.length - 1]).toContain('reason no committed arm solves 0 of 3 tasks');
  });

  it('prints an empty histogram when the fixture carries no rows', () => {
    const lines = consensusFloorLines(buildConsensusFloorRecord(fixtureOf([])));
    expect(lines.some((line) => line.endsWith('histogram '))).toBe(true);
  });
});

describe('the committed family fixture on disk', () => {
  it('replays the stored R509 record byte for byte from its fixture', async () => {
    const { readFileSync } = await import('node:fs');
    const { join } = await import('node:path');
    const root = process.cwd();
    const fixture = checkConsensusFloor(
      JSON.parse(readFileSync(join(root, 'eval/fixtures/longmemeval-consensus-floor.json'), 'utf8')) as unknown,
    );
    const stored = JSON.parse(
      readFileSync(join(root, 'eval/results/poc-longmemeval-consensus-floor-r509.json'), 'utf8'),
    ) as ConsensusRecord;
    const rebuilt = replayConsensusFloor(stored, fixture);
    expect(JSON.stringify(rebuilt)).toBe(JSON.stringify(stored));
    expect(rebuilt.dataset.tasks).toBe(500);
    expect(rebuilt.dataset.arms).toBe(14);
    expect(rebuilt.verdict).toMatchObject({
      floorHolds: true,
      flippableHolds: true,
      oracleBelowGate: true,
      dispatchRecommended: false,
    });
  });
});
