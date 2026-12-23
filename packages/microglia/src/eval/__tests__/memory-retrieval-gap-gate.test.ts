/**
 * Tests for the R386 memory retrieval-gap gate.
 *
 * The committed fixture is recomputed byte for byte, every verdict is flipped on its own rows,
 * null cells stay explicit, derivation from small adapter-valid records/fixtures is checked, and
 * every refusal branch is exercised.
 */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  RETRIEVAL_GAP_GATE_METRIC,
  RETRIEVAL_GAP_GATE_SCHEMA,
  RG_ARMS,
  RG_LANES,
  RG_SATURATION_FRACTION,
  buildMemoryRetrievalGapGate,
  checkMemoryRetrievalGapGate,
  deriveLocomoRetrievalRows,
  deriveLongMemEvalRetrievalRows,
  deriveRetrievalGapRows,
  memoryRetrievalGapGateLines,
  rgSha256Hex,
  validateRetrievalGapInput,
  type MemoryRetrievalGapRecord,
  type RgInput,
  type RgRow,
} from '../memory-retrieval-gap-gate.js';

const FIXTURE = join(process.cwd(), 'eval', 'fixtures', 'memory-retrieval-gap-gate.json');
const RECORD = join(process.cwd(), 'eval', 'results', 'poc-memory-retrieval-gap-r386.json');

type DeepMutable<T> = T extends readonly (infer U)[]
  ? DeepMutable<U>[]
  : T extends object
    ? { -readonly [K in keyof T]: DeepMutable<T[K]> }
    : T;

const FIXTURE_TEXT = readFileSync(FIXTURE, 'utf8');

function source() {
  return { path: 'eval/fixtures/memory-retrieval-gap-gate.json', sha256: rgSha256Hex(FIXTURE_TEXT) };
}

function load(): DeepMutable<Omit<RgInput, 'source'>> {
  const parsed = JSON.parse(readFileSync(FIXTURE, 'utf8')) as Omit<RgInput, 'source'>;
  return parsed as DeepMutable<Omit<RgInput, 'source'>>;
}

function build(
  mutate: (input: DeepMutable<Omit<RgInput, 'source'>>) => void = () => {},
): MemoryRetrievalGapRecord {
  const copy = load();
  mutate(copy);
  return buildMemoryRetrievalGapGate({ ...copy, source: source() } as unknown as RgInput);
}

function rowsOf(
  input: DeepMutable<Omit<RgInput, 'source'>>,
  lane: (typeof RG_LANES)[number],
  predicate: (row: RgRow) => boolean = () => true,
): DeepMutable<RgRow>[] {
  return input.rows.filter((row) => row.lane === lane && predicate(row)) as DeepMutable<RgRow>[];
}

function rejects(mutate: (input: Record<string, any>) => void): void {
  const copy = load() as unknown as Record<string, any>;
  mutate(copy);
  expect(
    () => buildMemoryRetrievalGapGate({ ...copy, source: source() } as unknown as RgInput),
  ).toThrow(RangeError);
}

const SOURCES = [
  { lane: 'longmemeval-s', record: 'r', recordSha256: 'a', fixture: 'f', fixtureSha256: 'b', derivedBy: 'd' },
  { lane: 'locomo10', record: 'r', recordSha256: 'a', fixture: 'f', fixtureSha256: 'b', derivedBy: 'd' },
];

const ONE_ROW: RgRow = {
  lane: 'longmemeval-s',
  stratum: 'multi-session',
  answerable: true,
  available: true,
  correct: true,
  stored: true,
  retrieved: true,
  goldChunks: 1,
  packUnits: 1,
  packChars: 10,
  maxChars: 100,
};

describe('the committed R386 record', () => {
  it('recomputes the stored record byte for byte', () => {
    const input = { ...load(), source: source() } as unknown as RgInput;
    const stored = JSON.parse(readFileSync(RECORD, 'utf8')) as MemoryRetrievalGapRecord;
    checkMemoryRetrievalGapGate(stored, input);
    expect(stored.metric).toBe(RETRIEVAL_GAP_GATE_METRIC);
    expect(stored.schema).toBe(RETRIEVAL_GAP_GATE_SCHEMA);
    expect(stored.verdicts.replicationVerified).toBe(true);
  });

  it('splits written-but-not-retrieved from never-written rows', () => {
    const record = build();
    const lme = record.lanes['longmemeval-s'];
    expect(lme.n).toBe(500);
    expect(lme.stored).toBe(259);
    expect(lme.retrieved).toBe(138);
    expect(lme.available).toBe(138);
    expect(lme.missedStored).toBe(121);
    expect(lme.missedStoredShareOfStored).toBe(0.4672);
    expect(lme.missedStoredShareOfWrong).toBe(0.3606);
    expect(lme.notStoredShareOfWrong).toBe(0.5);
    expect(lme.retrievalHeadroomPp).toBe(24.2);
    expect(lme.useHeadroomPp).toBe(9.2);
    expect(lme.accuracyRetrieved).toBe(0.6667);
    expect(lme.accuracyMissedStored).toBe(0.0165);
    expect(lme.emptyPackShare).toBe(0.288);
    expect(lme.strata['knowledge-update']?.storedRate).toBe(0.7692);
    expect(lme.strata['knowledge-update']?.retrievedRate).toBe(0.2692);
    expect(lme.strata['single-session-preference']?.storedRate).toBe(0);

    const locomo = record.lanes.locomo10;
    expect(locomo.n).toBe(1540);
    expect(locomo.stored).toBe(662);
    expect(locomo.retrieved).toBe(536);
    expect(locomo.missedStored).toBe(126);
    expect(locomo.retrievalHeadroomPp).toBe(8.18);
    expect(locomo.accuracyRetrieved).toBe(0.8713);
    expect(locomo.strata['multi-hop']?.storedRate).toBe(0.2482);
    expect(locomo.strata['open-domain']?.storedRate).toBe(0.1458);
    expect(record.verdicts.replicationVerified).toBe(true);
  });

  it('renders deterministic lines and exposes a flipped replication flag', () => {
    const lines = memoryRetrievalGapGateLines(build());
    expect(lines[0]).toBe(`metric: ${RETRIEVAL_GAP_GATE_METRIC}`);
    expect(lines.some((line) => line.startsWith('lane longmemeval-s: n=500 stored=259'))).toBe(true);
    expect(lines.some((line) => line.startsWith('  knowledge-update: n=78'))).toBe(true);
    expect(lines).toContain('replicationVerified: true');
    const broken = build((input) => {
      for (const row of rowsOf(input, 'longmemeval-s')) {
        row.packUnits = 1;
      }
    });
    expect(broken.verdicts.lmeEmptyPackShareAboveQuarter).toBe(false);
    expect(memoryRetrievalGapGateLines(broken)).toContain('replicationVerified: false');
  });

  it('pins the arm each full record was dispatched with', () => {
    expect(RG_ARMS['longmemeval-s']).toEqual({
      arm: 'cortex-notes-session-stem-time-hybrid',
      granularity: 'session',
      limit: 4,
      maxChars: 16_000,
    });
    expect(RG_ARMS.locomo10.arm).toBe('cortex-notes-stem-window-concise-time-hybrid');
    expect(RG_SATURATION_FRACTION).toBe(0.95);
  });
});

describe('verdicts are falsifiable one at a time', () => {
  it('flips stored-versus-available and missed-stored claims', () => {
    const equal = build((input) => {
      for (const row of input.rows) {
        row.stored = true;
        row.available = true;
        if (row.lane === 'locomo10' && row.stratum !== 'adversarial') row.retrieved = true;
      }
      for (const row of rowsOf(input, 'longmemeval-s', (r) => r.stored)) row.retrieved = true;
    });
    expect(equal.verdicts.lmeStoredExceedsAvailable).toBe(false);
    expect(equal.verdicts.locomoStoredExceedsAvailable).toBe(false);
    expect(equal.verdicts.lmeMissedStoredAboveQuarterOfStored).toBe(false);
    expect(equal.verdicts.locomoMissedStoredAboveTenthOfStored).toBe(false);

    const zeroStored = build((input) => {
      for (const row of rowsOf(input, 'longmemeval-s')) {
        row.stored = false;
        row.retrieved = false;
        row.available = false;
      }
    });
    expect(zeroStored.verdicts.lmeStoredExceedsAvailable).toBe(false);
    expect(zeroStored.verdicts.lmeMissedStoredAboveQuarterOfStored).toBe(false);
    expect(zeroStored.lanes['longmemeval-s'].retrievedGivenStored).toBeNull();
  });

  it('flips headroom, synthesis-share and saturation claims', () => {
    const flatAvailable = build((input) => {
      for (const row of rowsOf(input, 'longmemeval-s')) {
        row.available = true;
        row.stored = true;
      }
      for (const row of rowsOf(input, 'locomo10')) {
        row.available = true;
        row.stored = true;
      }
    });
    expect(flatAvailable.verdicts.lmeRetrievalHeadroomExceedsUse).toBe(false);
    expect(flatAvailable.verdicts.locomoRetrievalHeadroomExceedsUse).toBe(false);

    const allCorrect = build((input) => {
      for (const row of input.rows) row.correct = true;
    });
    expect(allCorrect.verdicts.lmeSynthesisNeededShareAboveTenth).toBe(false);
    expect(allCorrect.verdicts.locomoSynthesisNeededShareAboveTenth).toBe(false);
    expect(allCorrect.verdicts.lmeRetrievedAccuracyBeatsMissed).toBe(false);

    const saturated = build((input) => {
      for (const row of rowsOf(input, 'longmemeval-s')) row.packChars = row.maxChars;
      for (const row of rowsOf(input, 'locomo10')) row.packChars = 0;
    });
    expect(saturated.verdicts.lmePackSaturationBelowHalf).toBe(false);
    expect(saturated.verdicts.locomoPackSaturationAboveHalf).toBe(false);
  });

  it('flips stratum claims when the matching rows change', () => {
    const updateEmpty = build((input) => {
      for (const row of rowsOf(input, 'longmemeval-s', (r) => r.stratum === 'knowledge-update')) {
        row.stored = false;
        row.retrieved = false;
        row.available = false;
      }
    });
    expect(updateEmpty.verdicts.lmeKnowledgeUpdateStoredAboveHalf).toBe(false);
    expect(updateEmpty.verdicts.lmeKnowledgeUpdateRetrievalMissAboveHalf).toBe(false);

    const updateRetrieved = build((input) => {
      for (const row of rowsOf(input, 'longmemeval-s', (r) => r.stratum === 'knowledge-update' && r.stored)) {
        row.retrieved = true;
      }
    });
    expect(updateRetrieved.verdicts.lmeKnowledgeUpdateRetrievalMissAboveHalf).toBe(false);

    const temporalStored = build((input) => {
      for (const row of rowsOf(input, 'longmemeval-s', (r) => r.stratum === 'temporal-reasoning')) {
        row.stored = true;
      }
    });
    expect(temporalStored.verdicts.lmeTemporalStoredBelowHalf).toBe(false);

    const multiStored = build((input) => {
      for (const row of rowsOf(input, 'locomo10', (r) => r.stratum === 'multi-hop')) row.stored = true;
      for (const row of rowsOf(input, 'locomo10', (r) => r.stratum === 'open-domain')) row.stored = true;
    });
    expect(multiStored.verdicts.locomoMultiHopStoredBelowHalf).toBe(false);
    expect(multiStored.verdicts.locomoOpenDomainStoredBelowHalf).toBe(false);
  });

  it('flips the availability-equals-retrieved identity and accuracy comparison', () => {
    const mismatch = build((input) => {
      const lme = rowsOf(input, 'longmemeval-s', (r) => !r.available)[0]!;
      lme.available = true;
      lme.stored = true;
      lme.retrieved = false;
      const loco = rowsOf(input, 'locomo10', (r) => !r.available && r.answerable)[0]!;
      loco.available = false;
      loco.stored = true;
      loco.retrieved = true;
    });
    expect(mismatch.verdicts.lmeAvailableEqualsRetrieved).toBe(false);
    expect(mismatch.verdicts.locomoAvailableEqualsRetrieved).toBe(false);

    const reverseAccuracy = build((input) => {
      for (const row of rowsOf(input, 'longmemeval-s')) {
        if (row.retrieved) row.correct = false;
        else if (row.stored) row.correct = true;
      }
      for (const row of rowsOf(input, 'locomo10')) {
        if (row.retrieved) row.correct = false;
        else if (row.stored) row.correct = true;
      }
    });
    expect(reverseAccuracy.verdicts.lmeRetrievedAccuracyBeatsMissed).toBe(false);
    expect(reverseAccuracy.verdicts.locomoRetrievedAccuracyBeatsMissed).toBe(false);

    const noMissed = build((input) => {
      for (const row of rowsOf(input, 'longmemeval-s', (r) => r.stored)) row.retrieved = true;
    });
    expect(noMissed.lanes['longmemeval-s'].accuracyMissedStored).toBeNull();
    expect(noMissed.verdicts.lmeRetrievedAccuracyBeatsMissed).toBe(false);

    const multiFixed = build((input) => {
      for (const row of rowsOf(input, 'longmemeval-s', (r) => r.stratum === 'multi-session' && r.retrieved)) {
        row.correct = true;
      }
    });
    expect(multiFixed.verdicts.lmeMultiSessionRetrievedBelowNotStored).toBe(false);
  });

  it('keeps a missing stratum from crashing and turns its claim off', () => {
    const noUpdate = build((input) => {
      input.rows = input.rows.filter(
        (row) => !(row.lane === 'longmemeval-s' && row.stratum === 'knowledge-update'),
      );
      input.rows = input.rows.filter(
        (row) => !(row.lane === 'longmemeval-s' && row.stratum === 'single-session-preference'),
      );
    });
    expect(noUpdate.lanes['longmemeval-s'].strata['knowledge-update']).toBeUndefined();
    expect(noUpdate.lanes['longmemeval-s'].strata['single-session-preference']).toBeUndefined();
    expect(noUpdate.verdicts.lmeKnowledgeUpdateStoredAboveHalf).toBe(false);
    expect(noUpdate.verdicts.lmeKnowledgeUpdateRetrievalMissAboveHalf).toBe(false);
    expect(noUpdate.verdicts.lmeMultiSessionRetrievedBelowNotStored).toBe(true);
  });

  it('reports null cells and null bucket accuracy explicitly', () => {
    const input = {
      schema: RETRIEVAL_GAP_GATE_SCHEMA,
      source: source(),
      sources: SOURCES,
      rows: [
        { ...ONE_ROW, lane: 'longmemeval-s', correct: true },
        {
          ...ONE_ROW,
          lane: 'locomo10',
          stratum: 'single-hop',
          available: false,
          correct: false,
          stored: false,
          retrieved: false,
          goldChunks: 0,
          packUnits: 0,
          packChars: 0,
        },
      ],
      reference: ['x'],
      notes: ['y'],
    } as unknown as RgInput;
    const record = buildMemoryRetrievalGapGate(input);
    const lme = record.lanes['longmemeval-s'];
    expect(lme.accuracyMissedStored).toBeNull();
    expect(lme.accuracyNotStored).toBeNull();
    expect(lme.missedStoredShareOfWrong).toBeNull();
    expect(lme.notStoredShareOfWrong).toBeNull();
    expect(lme.wrongStoredRetrievedShare).toBeNull();
    const locomo = record.lanes.locomo10;
    expect(locomo.accuracyRetrieved).toBeNull();
    expect(locomo.storedRate).toBe(0);
    expect(locomo.missedStoredShareOfStored).toBeNull();
    expect(locomo.missedStoredShareOfWrong).toBe(0);
    expect(locomo.notStoredShareOfWrong).toBe(1);
  });
});

describe('derivation from small adapter-valid records and fixtures', () => {
  const lmeFixture = [
    {
      question_id: 'q1',
      question_type: 'single-session-user',
      question: 'what animal?',
      answer: 'zebra',
      question_date: '2023-01-02',
      haystack_sessions: [[{ role: 'user', content: 'I saw a zebra at the zoo' }]],
      haystack_dates: ['2023-01-01'],
      haystack_session_ids: ['s1'],
    },
    {
      question_id: 'q2',
      question_type: 'knowledge-update',
      question: 'which colour?',
      answer: 'turquoise',
      question_date: '2023-01-02',
      haystack_sessions: [[{ role: 'assistant', content: 'the sky was blue' }]],
      haystack_dates: ['2023-01-01'],
      haystack_session_ids: ['s1'],
    },
  ];
  const lmeRecord = {
    arm: 'cortex-notes-session-stem-time-hybrid',
    items: [
      { id: 'q1', pack: { rendered: '- saw a zebra', ids: ['q1#m0000'] }, correct: true },
      { id: 'q2', pack: { rendered: '', ids: [] }, correct: false },
    ],
  };
  const locomoFixture = [
    {
      sample_id: 'c1',
      conversation: {
        speaker_a: 'A',
        speaker_b: 'B',
        session_1: [{ speaker: 'A', dia_id: 'D1:1', text: 'my cat is red' }],
        session_1_date_time: '2023-05-01',
      },
      qa: [
        { question: 'what colour is the cat?', category: 4, answer: 'red', evidence: ['D1:1'] },
        { question: 'unrelated?', category: 5, evidence: ['D1:1'] },
      ],
    },
  ];
  const locomoRecord = {
    arm: 'cortex-notes-stem-window-concise-time-hybrid',
    items: [
      { id: 'c1:q0', pack: { rendered: 'red', ids: ['c1:q0#m0000'] }, correct: true },
      { id: 'c1:q1', pack: { rendered: '', ids: [] }, correct: false },
    ],
  };

  it('marks stored, retrieved and available rows from the ingestion units', () => {
    const rows = deriveRetrievalGapRows(lmeRecord, lmeFixture, locomoRecord, locomoFixture);
    expect(rows).toHaveLength(4);
    expect(rows[0]).toMatchObject({
      lane: 'longmemeval-s',
      stratum: 'single-session-user',
      answerable: true,
      available: true,
      correct: true,
      stored: true,
      retrieved: true,
      goldChunks: 1,
      packUnits: 1,
      maxChars: 16_000,
    });
    expect(rows[0]?.packChars).toBe('- saw a zebra'.length);
    expect(rows[1]).toMatchObject({
      lane: 'longmemeval-s',
      stratum: 'knowledge-update',
      answerable: true,
      available: false,
      stored: false,
      retrieved: false,
      goldChunks: 0,
    });
    expect(rows[2]).toMatchObject({
      lane: 'locomo10',
      stratum: 'single-hop',
      answerable: true,
      stored: true,
      retrieved: true,
      available: true,
      correct: true,
    });
    expect(rows[3]).toMatchObject({
      lane: 'locomo10',
      stratum: 'adversarial',
      answerable: false,
      stored: false,
      retrieved: false,
      available: false,
    });
  });

  it('does not credit a stored unit when the pack retrieved a different unit', () => {
    const separate = deriveLongMemEvalRetrievalRows(
      { arm: lmeRecord.arm, items: [{ id: 'q1', pack: { rendered: 'nothing', ids: ['q1#m0099'] } }] },
      lmeFixture,
    );
    expect(separate[0]).toMatchObject({ stored: true, retrieved: false, available: false });
    const onlyLocomo = deriveLocomoRetrievalRows({ arm: locomoRecord.arm, items: [] }, locomoFixture);
    expect(onlyLocomo).toEqual([]);
  });

  it('refuses a record from another arm, without items, or with a malformed item', () => {
    expect(() => deriveLongMemEvalRetrievalRows({ arm: 'other', items: [] }, lmeFixture)).toThrow(
      /is not the gate's arm/,
    );
    expect(() => deriveLocomoRetrievalRows({}, locomoFixture)).toThrow(/no items list/);
    expect(() => deriveLocomoRetrievalRows({ arm: 'other', items: [] }, locomoFixture)).toThrow(
      /is not the gate's arm/,
    );
    expect(() =>
      deriveLongMemEvalRetrievalRows(
        { arm: lmeRecord.arm, items: [{ id: 'q1', pack: { rendered: 'x', ids: [1] } }] },
        lmeFixture,
      ),
    ).toThrow(/is malformed/);
    expect(() =>
      deriveLongMemEvalRetrievalRows(
        { arm: lmeRecord.arm, items: [{ id: 'missing', pack: { rendered: '', ids: [] } }] },
        lmeFixture,
      ),
    ).toThrow(/is not in the fixture/);
    expect(() =>
      deriveLocomoRetrievalRows(
        { arm: locomoRecord.arm, items: [{ id: 'missing', pack: { rendered: '', ids: [] } }] },
        locomoFixture,
      ),
    ).toThrow(/is not in the fixture/);
    expect(() =>
      deriveLongMemEvalRetrievalRows({ arm: lmeRecord.arm, items: [{ id: 'q1', pack: { rendered: 1, ids: [] } }] }, lmeFixture),
    ).toThrow(/is malformed/);
  });
});

describe('input validation and refusal branches', () => {
  it('refuses a malformed input envelope, source or list', () => {
    expect(() => buildMemoryRetrievalGapGate(null as unknown as RgInput)).toThrow(/input must be an object/);
    rejects((input) => {
      input['schema'] = 'other';
    });
    const noSource = load() as unknown as Record<string, unknown>;
    expect(() => validateRetrievalGapInput({ ...noSource, source: undefined })).toThrow(
      /source must carry path and sha256/,
    );
    const withSource = { ...(load() as unknown as Record<string, unknown>), source: source() };
    expect(() => validateRetrievalGapInput({ ...withSource, sources: [] })).toThrow(
      /sources must be a non-empty list/,
    );
    expect(() => validateRetrievalGapInput({ ...withSource, sources: [null] })).toThrow(
      /source 0 must be an object/,
    );
    rejects((input) => {
      input.sources[0] = { ...input.sources[0], lane: 'nope' };
    });
    rejects((input) => {
      delete input.sources[0]!.record;
    });
    rejects((input) => {
      input.reference = [];
    });
    rejects((input) => {
      input.notes = [];
    });
    rejects((input) => {
      input.reference = [1 as unknown as string];
    });
    rejects((input) => {
      input.notes = ['this mentions nl2sql'];
    });
  });

  it('refuses malformed rows and inconsistent retrieved flags', () => {
    const withSource = { ...(load() as unknown as Record<string, unknown>), source: source() };
    expect(() => validateRetrievalGapInput({ ...withSource, rows: [] })).toThrow(
      /rows must be a non-empty list/,
    );
    expect(() => validateRetrievalGapInput({ ...withSource, rows: [null] })).toThrow(
      /row 0 must be an object/,
    );
    rejects((input) => {
      input.rows[0]!.lane = 'nope';
    });
    rejects((input) => {
      input.rows[0]!.stratum = 'nope';
    });
    rejects((input) => {
      input.rows[0]!.available = 'yes';
    });
    rejects((input) => {
      input.rows[0]!.goldChunks = -1;
    });
    rejects((input) => {
      input.rows[0]!.packUnits = 1.5;
    });
    rejects((input) => {
      input.rows[0]!.maxChars = 0;
    });
    rejects((input) => {
      input.rows[0]!.stored = false;
      input.rows[0]!.retrieved = true;
    });
  });

  it('refuses missing lanes, empty lanes and lanes with no answerable row', () => {
    const onlyLme = load();
    onlyLme.rows = onlyLme.rows.filter((row) => row.lane === 'longmemeval-s');
    expect(() =>
      buildMemoryRetrievalGapGate({ ...onlyLme, source: source() } as unknown as RgInput),
    ).toThrow(/lane 'locomo10' has no rows/);

    const noAnswerable = load();
    noAnswerable.rows = noAnswerable.rows.filter(
      (row) => !(row.lane === 'locomo10' && row.answerable),
    );
    expect(() =>
      buildMemoryRetrievalGapGate({ ...noAnswerable, source: source() } as unknown as RgInput),
    ).toThrow(/lane 'locomo10' has no answerable rows/);

    const noSource = load();
    noSource.sources = noSource.sources.filter((entry) => entry.lane === 'longmemeval-s');
    expect(() =>
      buildMemoryRetrievalGapGate({ ...noSource, source: source() } as unknown as RgInput),
    ).toThrow(/sources must include every lane/);
  });

  it('checks schema and recomputation drift', () => {
    const input = { ...load(), source: source() } as unknown as RgInput;
    const record = buildMemoryRetrievalGapGate(input);
    expect(() => checkMemoryRetrievalGapGate({ ...record, schema: 'x' }, input)).toThrow(
      /record schema mismatch/,
    );
    expect(() => checkMemoryRetrievalGapGate({ ...record, notes: ['changed'] }, input)).toThrow(
      /does not recompute/,
    );
    expect(() =>
      checkMemoryRetrievalGapGate(null as unknown as MemoryRetrievalGapRecord, input),
    ).toThrow(/record schema mismatch/);
  });
});
