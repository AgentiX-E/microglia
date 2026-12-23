/**
 * Tests for the R385 memory availability and use gate.
 *
 * Arithmetic, strata, null cells, the replay policies, derivation from a tiny record/fixture pair
 * and every refusal branch are exercised directly; the committed fixture is perturbed for each
 * verdict and the record is recomputed byte for byte.
 */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  MEMORY_AVAILABILITY_GATE_METRIC,
  MEMORY_AVAILABILITY_GATE_SCHEMA,
  MA_LANES,
  MA_POLICIES,
  answerInPack,
  buildMemoryAvailabilityGate,
  checkMemoryAvailabilityGate,
  deriveLocomoRows,
  deriveLmeRows,
  deriveMemoryAvailabilityRows,
  maSha256Hex,
  memoryAvailabilityGateLines,
  normaliseAnswer,
  policyOutcome,
  validateMemoryAvailabilityInput,
  type MaEpisode,
  type MaInput,
  type MaRow,
  type MemoryAvailabilityRecord,
} from '../memory-availability-gate.js';

const FIXTURE = join(process.cwd(), 'eval', 'fixtures', 'memory-availability-gate.json');
const RECORD = join(process.cwd(), 'eval', 'results', 'poc-memory-availability-r385.json');

type DeepMutable<T> = T extends readonly (infer U)[]
  ? DeepMutable<U>[]
  : T extends object
    ? { -readonly [K in keyof T]: DeepMutable<T[K]> }
    : T;

const FIXTURE_TEXT = readFileSync(FIXTURE, 'utf8');

function source() {
  return { path: 'eval/fixtures/memory-availability-gate.json', sha256: maSha256Hex(FIXTURE_TEXT) };
}

function load(): DeepMutable<Omit<MaInput, 'source'>> {
  const parsed = JSON.parse(readFileSync(FIXTURE, 'utf8')) as Omit<MaInput, 'source'>;
  return parsed as DeepMutable<Omit<MaInput, 'source'>>;
}

function build(mutate: (input: DeepMutable<Omit<MaInput, 'source'>>) => void = () => {}): MemoryAvailabilityRecord {
  const copy = load();
  mutate(copy);
  return buildMemoryAvailabilityGate({ ...copy, source: source() } as unknown as MaInput);
}

function rejects(mutate: (input: Record<string, any>) => void): void {
  const copy = load() as unknown as Record<string, any>;
  mutate(copy);
  expect(() => buildMemoryAvailabilityGate({ ...copy, source: source() } as unknown as MaInput)).toThrow(
    RangeError,
  );
}

describe('answer availability oracle', () => {
  it('normalises whitespace and case and keeps short answers on token boundaries', () => {
    expect(normaliseAnswer('  Hello   WORLD ')).toBe('hello world');
    expect(answerInPack('Saw 17 birds', '7')).toBe(false);
    expect(answerInPack('count is 7 today', '7')).toBe(true);
    expect(answerInPack('Business   Administration', 'business administration')).toBe(true);
    expect(answerInPack('anything', '')).toBe(false);
    expect(answerInPack('a.b', 'a.b')).toBe(true);
    expect(answerInPack('a+b', 'a+b')).toBe(true);
    expect(answerInPack('a(b)', 'a(b)')).toBe(true);
  });
});

describe('the committed R385 record', () => {
  it('recomputes the stored record byte for byte', () => {
    const input = { ...load(), source: source() } as unknown as MaInput;
    const stored = JSON.parse(readFileSync(RECORD, 'utf8')) as MemoryAvailabilityRecord;
    checkMemoryAvailabilityGate(stored, input);
    expect(stored.metric).toBe(MEMORY_AVAILABILITY_GATE_METRIC);
    expect(stored.schema).toBe(MEMORY_AVAILABILITY_GATE_SCHEMA);
    expect(stored.verdicts.replicationVerified).toBe(true);
  });

  it('reports availability, use lift and retrieval-bound failure shares', () => {
    const record = build();
    const lme = record.lanes['longmemeval-s'];
    expect(lme.n).toBe(500);
    expect(lme.available).toBe(138);
    expect(lme.accuracy).toBe(0.34);
    expect(lme.accuracyAvailable).toBe(0.6667);
    expect(lme.accuracyAbsent).toBe(0.2155);
    expect(lme.liftPp).toBe(45.12);
    expect(lme.retrievalBoundShare).toBe(0.8606);
    expect(lme.useHeadroomPp).toBe(9.2);
    const locomo = record.lanes.locomo10;
    expect(locomo.n).toBe(1540);
    expect(locomo.available).toBe(536);
    expect(locomo.accuracy).toBe(0.5773);
    expect(locomo.accuracyAvailable).toBe(0.8713);
    expect(locomo.accuracyAbsent).toBe(0.4203);
    expect(locomo.retrievalBoundShare).toBe(0.894);
    expect(locomo.strata['adversarial']?.accuracy).toBe(0.1323);
    expect(record.replay.success).toEqual({
      noMemory: 2,
      verbatimReplay: 6,
      lastWriteWins: 8,
      conflictKeyReversal: 10,
      contextRefusal: 10,
      reconstruct: 12,
    });
  });

  it('renders deterministic lines including strata and every verdict', () => {
    const lines = memoryAvailabilityGateLines(build());
    expect(lines[0]).toBe(`metric: ${MEMORY_AVAILABILITY_GATE_METRIC}`);
    expect(lines.some((line) => line.startsWith('lane longmemeval-s: n=500 available=138'))).toBe(true);
    expect(lines.some((line) => line.startsWith('  multi-session: n=133'))).toBe(true);
    expect(lines).toContain(
      'replay: episodes=12 noMemory=2 verbatimReplay=6 lastWriteWins=8 conflictKeyReversal=10 contextRefusal=10 reconstruct=12',
    );
    expect(lines).toContain('replicationVerified: true');
    const flipped = build((input) => {
      for (const row of input.rows) {
        if (row.lane === 'longmemeval-s') row.available = true;
      }
    });
    expect(memoryAvailabilityGateLines(flipped)).toContain('replicationVerified: false');
  });
});

describe('verdicts are falsifiable one at a time', () => {
  it('flips availability, lift and retrieval-dominance checks on lane rows', () => {
    const allAvailable = build((input) => {
      for (const row of input.rows) {
        if (row.lane === 'longmemeval-s') row.available = true;
      }
    });
    expect(allAvailable.verdicts.lmeAvailabilityBelowHalf).toBe(false);
    expect(allAvailable.verdicts.lmeAvailabilityLiftPositive).toBe(false);

    const allCorrect = build((input) => {
      for (const row of input.rows) {
        if (row.lane === 'longmemeval-s' && !row.correct) row.correct = true;
      }
    });
    expect(allCorrect.verdicts.lmeRetrievalDominates).toBe(false);

    const locoAvailable = build((input) => {
      for (const row of input.rows) {
        if (row.lane === 'locomo10') row.available = true;
      }
    });
    expect(locoAvailable.verdicts.locomoAvailabilityBelowHalf).toBe(false);
    expect(locoAvailable.verdicts.locomoAvailabilityLiftPositive).toBe(false);

    const locoCorrect = build((input) => {
      for (const row of input.rows) {
        if (row.lane === 'locomo10' && !row.correct) row.correct = true;
      }
    });
    expect(locoCorrect.verdicts.locomoRetrievalDominates).toBe(false);
  });

  it('flips stratum checks on the matching rows', () => {
    const update = build((input) => {
      for (const row of input.rows) {
        if (row.lane === 'longmemeval-s' && row.stratum === 'knowledge-update') row.available = true;
      }
    });
    expect(update.verdicts.lmeKnowledgeUpdateAvailabilityLow).toBe(false);

    const temporal = build((input) => {
      for (const row of input.rows) {
        if (row.lane === 'longmemeval-s' && row.stratum === 'temporal-reasoning') row.available = true;
      }
    });
    expect(temporal.verdicts.lmeTemporalAvailabilityLow).toBe(false);

    const multi = build((input) => {
      for (const row of input.rows) {
        if (row.lane === 'longmemeval-s' && row.stratum === 'multi-session' && row.available) {
          row.correct = true;
        }
      }
    });
    expect(multi.verdicts.lmeMultiSessionUseInversion).toBe(false);

    const locoTemporal = build((input) => {
      for (const row of input.rows) {
        if (row.lane === 'locomo10' && row.stratum === 'temporal-reasoning' && row.available) {
          row.correct = false;
        }
      }
    });
    expect(locoTemporal.verdicts.locomoTemporalUseHigh).toBe(false);

    const single = build((input) => {
      for (const row of input.rows) {
        if (row.lane === 'locomo10' && row.stratum === 'single-hop' && row.available) {
          row.correct = false;
        }
      }
    });
    expect(single.verdicts.locomoSingleHopUseHigh).toBe(false);

    const adversarial = build((input) => {
      for (const row of input.rows) {
        if (row.lane === 'locomo10' && row.stratum === 'adversarial') row.correct = false;
      }
    });
    expect(adversarial.verdicts.locomoAdversarialFalseAnswers).toBe(false);
  });

  it('flips replay verdicts when the episode set changes', () => {
    const flat = build((input) => {
      input.replay = input.replay
        .filter((episode) => episode.scenario === 'contextMatch')
        .map((episode) => episode);
    });
    expect(flat.replay.episodes).toBe(4);
    expect(flat.verdicts.replayConflictBeatsVerbatim).toBe(false);
    expect(flat.verdicts.replayRefusalBeatsVerbatim).toBe(false);
    expect(flat.verdicts.replayReconstructBeatsRefusal).toBe(false);

    const allNull = build((input) => {
      for (const episode of input.replay) episode.gold = null;
    });
    expect(allNull.replay.success.noMemory).toBe(12);
    expect(allNull.verdicts.replayNoMemoryLow).toBe(false);
  });

  it('keeps a stratum missing from the rows from failing a verdict by crash', () => {
    const noUpdate = build((input) => {
      input.rows = input.rows.filter(
        (row) => !(row.lane === 'longmemeval-s' && row.stratum === 'knowledge-update'),
      );
    });
    expect(noUpdate.lanes['longmemeval-s'].strata['knowledge-update']).toBeUndefined();
    expect(noUpdate.verdicts.lmeKnowledgeUpdateAvailabilityLow).toBe(false);
  });
});

describe('null cells are explicit rather than zero', () => {
  it('reports null accuracy, lift and retrieval share when a cell has no rows on one side', () => {
    const input = {
      schema: MEMORY_AVAILABILITY_GATE_SCHEMA,
      source: source(),
      sources: [
        {
          lane: 'longmemeval-s',
          record: 'r',
          recordSha256: 'a',
          fixture: 'f',
          fixtureSha256: 'b',
          derivedBy: 'd',
        },
        {
          lane: 'locomo10',
          record: 'r',
          recordSha256: 'a',
          fixture: 'f',
          fixtureSha256: 'b',
          derivedBy: 'd',
        },
      ],
      rows: [
        { lane: 'longmemeval-s', stratum: 'multi-session', available: true, correct: true, answerable: true },
        { lane: 'locomo10', stratum: 'single-hop', available: true, correct: true, answerable: true },
      ],
      replay: load().replay,
      reference: ['x'],
      notes: ['y'],
    } as unknown as MaInput;
    const record = buildMemoryAvailabilityGate(input);
    const lme = record.lanes['longmemeval-s'];
    expect(lme.accuracyAvailable).toBe(1);
    expect(lme.accuracyAbsent).toBeNull();
    expect(lme.liftPp).toBeNull();
    expect(lme.retrievalBoundShare).toBeNull();
    expect(lme.strata['multi-session']?.accuracy).toBe(1);
    const locomo = record.lanes.locomo10;
    expect(locomo.accuracyAvailable).toBe(1);
    expect(locomo.accuracyAbsent).toBeNull();
    expect(locomo.liftPp).toBeNull();
    expect(locomo.strata['multi-session']).toBeUndefined();
  });

  it('handles a lane whose only rows are unanswerable', () => {
    const input = {
      schema: MEMORY_AVAILABILITY_GATE_SCHEMA,
      source: source(),
      sources: [
        {
          lane: 'longmemeval-s',
          record: 'r',
          recordSha256: 'a',
          fixture: 'f',
          fixtureSha256: 'b',
          derivedBy: 'd',
        },
        {
          lane: 'locomo10',
          record: 'r',
          recordSha256: 'a',
          fixture: 'f',
          fixtureSha256: 'b',
          derivedBy: 'd',
        },
      ],
      rows: [
        { lane: 'longmemeval-s', stratum: 'multi-session', available: true, correct: true, answerable: true },
        { lane: 'locomo10', stratum: 'adversarial', available: false, correct: false, answerable: false },
      ],
      replay: load().replay,
      reference: ['x'],
      notes: ['y'],
    } as unknown as MaInput;
    const record = buildMemoryAvailabilityGate(input);
    expect(record.lanes.locomo10.n).toBe(0);
    expect(record.lanes.locomo10.accuracy).toBe(0);
    expect(record.lanes.locomo10.accuracyAvailable).toBeNull();
    expect(record.lanes.locomo10.strata['adversarial']?.n).toBe(1);
  });
});

describe('replay policies', () => {
  const base: MaEpisode = {
    id: 'e1',
    scenario: 'valueReversal',
    writes: [
      { step: 1, key: 'k', value: 'old', context: 'a' },
      { step: 2, key: 'k', value: 'new', context: 'a' },
    ],
    query: { key: 'k', context: 'a' },
    gold: 'new',
  };

  it('computes each policy outcome over ordered writes', () => {
    expect(policyOutcome(base, 'noMemory')).toBeNull();
    expect(policyOutcome(base, 'verbatimReplay')).toBe('old');
    expect(policyOutcome(base, 'lastWriteWins')).toBe('new');
    expect(policyOutcome(base, 'conflictKeyReversal')).toBe('new');
    expect(policyOutcome(base, 'contextRefusal')).toBe('new');
    expect(policyOutcome(base, 'reconstruct')).toBe('new');
  });

  it('refuses on context mismatch and reconstructs only when an adaptation exists', () => {
    const shifted: MaEpisode = {
      ...base,
      writes: [
        { step: 1, key: 'k', value: 'v', context: 'a' },
        { step: 2, key: 'other', value: 'x', context: 'b' },
      ],
      query: { key: 'k', context: 'b' },
      gold: null,
    };
    expect(policyOutcome(shifted, 'conflictKeyReversal')).toBeNull();
    expect(policyOutcome(shifted, 'contextRefusal')).toBeNull();
    expect(policyOutcome(shifted, 'reconstruct')).toBeNull();
    const adapted: MaEpisode = {
      ...shifted,
      writes: [{ step: 1, key: 'k', value: 'v', context: 'a', adaptation: { b: 'w' } }],
      gold: 'w',
    };
    expect(policyOutcome(adapted, 'reconstruct')).toBe('w');
    expect(policyOutcome(adapted, 'contextRefusal')).toBeNull();
  });

  it('returns null for every policy when the query key was never written', () => {
    const empty: MaEpisode = {
      ...base,
      writes: [{ step: 1, key: 'other', value: 'x', context: 'a' }],
    };
    for (const policy of MA_POLICIES) expect(policyOutcome(empty, policy)).toBeNull();
  });
});

describe('derivation from a tiny record and fixture pair', () => {
  const lmeRecord = {
    items: [
      { id: 'q1', pack: { rendered: 'the answer is 7 birds' }, correct: true },
      { id: 'q2', pack: { rendered: 'the answer is 17 birds' }, correct: false },
    ],
  };
  const lmeFixture = [
    { question_id: 'q1', question_type: 'single-session-user', answer: 7 },
    { question_id: 'q2', question_type: 'knowledge-update', answer: '7' },
  ];
  const locomoRecord = {
    items: [
      { id: 'c1:q0', pack: { rendered: 'colour is red' }, correct: true },
      { id: 'c1:q1', pack: { rendered: 'nothing' }, correct: false },
    ],
  };
  const locomoFixture = [
    {
      sample_id: 'c1',
      qa: [
        { category: 4, answer: 'red' },
        { category: 5 },
      ],
    },
  ];

  it('builds compact rows with the answerable flag and token-boundary match', () => {
    const rows = deriveMemoryAvailabilityRows(lmeRecord, lmeFixture, locomoRecord, locomoFixture);
    expect(rows).toEqual([
      { lane: 'longmemeval-s', stratum: 'single-session-user', available: true, correct: true, answerable: true },
      { lane: 'longmemeval-s', stratum: 'knowledge-update', available: false, correct: false, answerable: true },
      { lane: 'locomo10', stratum: 'single-hop', available: true, correct: true, answerable: true },
      { lane: 'locomo10', stratum: 'adversarial', available: false, correct: false, answerable: false },
    ]);
  });

  it('refuses malformed derivation inputs branch by branch', () => {
    expect(() => deriveLmeRows(lmeRecord, {})).toThrow(/longmemeval fixture must be an array/);
    expect(() => deriveLmeRows(lmeRecord, [{ question_type: 'x' }])).toThrow(/no question_id/);
    expect(() => deriveLmeRows({}, lmeFixture)).toThrow(/record has no items list/);
    expect(() => deriveLmeRows({ items: [{ id: 'zz', pack: { rendered: '' } }] }, lmeFixture)).toThrow(
      /is not in the fixture/,
    );
    expect(() =>
      deriveLmeRows(lmeRecord, [{ question_id: 'q1', question_type: 'mystery', answer: 'x' }]),
    ).toThrow(/unknown longmemeval question_type/);
    expect(() => deriveLocomoRows(locomoRecord, {})).toThrow(/locomo fixture must be an array/);
    expect(() => deriveLocomoRows(locomoRecord, [{ sample_id: 'c1' }])).toThrow(/no sample_id or qa list/);
    expect(() => deriveLocomoRows({}, locomoFixture)).toThrow(/record has no items list/);
    expect(() => deriveLocomoRows({ items: [{ id: 'bad', pack: { rendered: '' } }] }, locomoFixture)).toThrow(
      /not sample:q<index>/,
    );
    expect(() =>
      deriveLocomoRows({ items: [{ id: 'zz:q0', pack: { rendered: '' } }] }, locomoFixture),
    ).toThrow(/has no conversation/);
    expect(() =>
      deriveLocomoRows({ items: [{ id: 'c1:q9', pack: { rendered: '' } }] }, locomoFixture),
    ).toThrow(/has no question/);
    expect(() =>
      deriveLocomoRows(
        { items: [{ id: 'c1:q0', pack: { rendered: '' } }] },
        [{ sample_id: 'c1', qa: [{ category: 9, answer: 'x' }] }],
      ),
    ).toThrow(/unknown locomo category/);
  });
});

describe('input validation refuses malformed fixtures', () => {
  it('checks schema, source, sources, rows, replay, reference and notes', () => {
    rejects((input) => {
      input['schema'] = 'other/1';
    });
    expect(() => validateMemoryAvailabilityInput(load())).toThrow(/source must carry path and sha256/);
    const noSource = load() as unknown as Record<string, any>;
    expect(() =>
      buildMemoryAvailabilityGate({ ...noSource, source: { path: 'p' } } as unknown as MaInput),
    ).toThrow(/source must carry path and sha256/);
    rejects((input) => {
      input['sources'] = [];
    });
    rejects((input) => {
      input['sources'][0]['lane'] = 'other';
    });
    rejects((input) => {
      input['sources'][0]['record'] = '';
    });
    rejects((input) => {
      input['rows'] = [];
    });
    rejects((input) => {
      input['rows'][0]['lane'] = 'other';
    });
    rejects((input) => {
      input['rows'][0]['stratum'] = 'mystery';
    });
    rejects((input) => {
      input['rows'][0]['available'] = 'yes';
    });
    rejects((input) => {
      input['rows'][0]['correct'] = 1;
    });
    rejects((input) => {
      input['rows'][0]['answerable'] = null;
    });
    rejects((input) => {
      input['replay'] = [];
    });
    rejects((input) => {
      input['replay'][0]['id'] = 'm02';
    });
    rejects((input) => {
      input['replay'][0]['id'] = '';
    });
    rejects((input) => {
      input['replay'][0]['scenario'] = 'mystery';
    });
    rejects((input) => {
      input['replay'][0]['writes'] = [];
    });
    rejects((input) => {
      input['replay'][0]['query'] = { key: 1 };
    });
    rejects((input) => {
      input['replay'][0]['writes'][0]['step'] = 0;
    });
    rejects((input) => {
      input['replay'][0]['writes'][1] = { ...input['replay'][0]['writes'][0] };
    });
    rejects((input) => {
      input['replay'][0]['writes'][0]['key'] = '';
    });
    rejects((input) => {
      input['replay'][0]['writes'][0]['adaptation'] = [];
    });
    rejects((input) => {
      input['replay'][0]['writes'][0]['adaptation'] = { ctx: '' };
    });
    rejects((input) => {
      input['replay'][0]['writes'] = [{ ...input['replay'][0]['writes'][0], key: 'other' }];
    });
    rejects((input) => {
      input['replay'][0]['gold'] = '';
    });
    rejects((input) => {
      input['replay'][0]['gold'] = 7;
    });
    rejects((input) => {
      input['reference'] = [];
    });
    rejects((input) => {
      input['notes'] = [1];
    });
    rejects((input) => {
      input['notes'] = [];
    });
    rejects((input) => {
      input['notes'][0] = 'this mentions nl2sql';
    });
    rejects((input) => {
      input['rows'] = null;
    });
    rejects((input) => {
      input['rows'][0] = 'x';
    });
    rejects((input) => {
      input['replay'][0] = 'x';
    });
    rejects((input) => {
      input['replay'][0] = null;
    });
    rejects((input) => {
      input['sources'][0] = null;
    });
    expect(() => validateMemoryAvailabilityInput(null)).toThrow(/input must be an object/);
  });

  it('requires a lane reading for every source and consistent schema/metric fields', () => {
    const input = { ...load(), source: source() } as unknown as MaInput;
    const noLocomo = {
      ...input,
      rows: input.rows.filter((row) => row.lane === 'longmemeval-s'),
    } as unknown as MaInput;
    expect(() => buildMemoryAvailabilityGate(noLocomo)).toThrow(/lane 'locomo10' has no rows/);
    const noSource = { ...input, sources: input.sources.filter((s) => s.lane === 'longmemeval-s') };
    expect(() => buildMemoryAvailabilityGate(noSource as unknown as MaInput)).toThrow(
      /sources must include every lane/,
    );
    const custom = buildMemoryAvailabilityGate({ ...input, metric: 'custom/metric' } as unknown as MaInput);
    expect(custom.metric).toBe('custom/metric');
    expect(custom.dimensions.map((d) => d.name)).toEqual([
      'availability',
      'use',
      'adversarial',
      'replay',
      'on-policy',
    ]);
  });

  it('checkMemoryAvailabilityGate rejects drift, schema mismatch and malformed records', () => {
    const input = { ...load(), source: source() } as unknown as MaInput;
    const record = buildMemoryAvailabilityGate(input);
    expect(() => checkMemoryAvailabilityGate(null as never, input)).toThrow(/record schema mismatch/);
    expect(() =>
      checkMemoryAvailabilityGate({ ...record, schema: 'other/1' } as unknown as MemoryAvailabilityRecord, input),
    ).toThrow(/record schema mismatch/);
    expect(() =>
      checkMemoryAvailabilityGate(
        { ...record, verdicts: { ...record.verdicts, lmeAvailabilityBelowHalf: false } } as MemoryAvailabilityRecord,
        input,
      ),
    ).toThrow(/does not recompute/);
    expect(MA_LANES).toEqual(['longmemeval-s', 'locomo10']);
  });
});
