/**
 * Tests for the R388 memory evidence-coverage gate.
 *
 * The committed fixture is recomputed byte for byte, every verdict is flipped on its own rows,
 * null cells stay explicit, derivation from small adapter-valid records/fixtures is checked, and
 * every refusal branch is exercised.
 */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  EC_ARMS,
  EC_COVERAGES,
  EC_LANES,
  EVIDENCE_COVERAGE_GATE_METRIC,
  EVIDENCE_COVERAGE_GATE_SCHEMA,
  buildMemoryEvidenceCoverageGate,
  checkMemoryEvidenceCoverageGate,
  deriveEvidenceCoverageRows,
  deriveLocomoEvidenceRows,
  deriveLongMemEvalEvidenceRows,
  ecSha256Hex,
  memoryEvidenceCoverageGateLines,
  validateEvidenceCoverageInput,
  type EcInput,
  type EcRow,
  type MemoryEvidenceCoverageRecord,
} from '../memory-evidence-coverage-gate.js';

const FIXTURE = join(process.cwd(), 'eval', 'fixtures', 'memory-evidence-coverage-gate.json');
const RECORD = join(process.cwd(), 'eval', 'results', 'poc-memory-evidence-coverage-r388.json');

type DeepMutable<T> = T extends readonly (infer U)[]
  ? DeepMutable<U>[]
  : T extends object
    ? { -readonly [K in keyof T]: DeepMutable<T[K]> }
    : T;

const FIXTURE_TEXT = readFileSync(FIXTURE, 'utf8');

function source() {
  return {
    path: 'eval/fixtures/memory-evidence-coverage-gate.json',
    sha256: ecSha256Hex(FIXTURE_TEXT),
  };
}

function load(): DeepMutable<Omit<EcInput, 'source'>> {
  const parsed = JSON.parse(FIXTURE_TEXT) as Omit<EcInput, 'source'>;
  return parsed as DeepMutable<Omit<EcInput, 'source'>>;
}

function build(
  mutate: (input: DeepMutable<Omit<EcInput, 'source'>>) => void = () => {},
): MemoryEvidenceCoverageRecord {
  const copy = load();
  mutate(copy);
  return buildMemoryEvidenceCoverageGate({ ...copy, source: source() } as unknown as EcInput);
}

function rowsOf(
  input: DeepMutable<Omit<EcInput, 'source'>>,
  lane: (typeof EC_LANES)[number],
  predicate: (row: EcRow) => boolean = () => true,
): DeepMutable<EcRow>[] {
  return input.rows.filter((row) => row.lane === lane && predicate(row)) as DeepMutable<EcRow>[];
}

function rejects(mutate: (input: Record<string, any>) => void): void {
  const copy = load() as unknown as Record<string, any>;
  mutate(copy);
  expect(
    () => buildMemoryEvidenceCoverageGate({ ...copy, source: source() } as unknown as EcInput),
  ).toThrow(RangeError);
}

function setCoverage(row: DeepMutable<EcRow>, coverage: (typeof EC_COVERAGES)[number]): void {
  if (coverage === 'complete') {
    row.evidenceUnits = Math.max(row.evidenceUnits, 1);
    row.evidenceInPack = row.evidenceUnits;
  } else if (coverage === 'partial') {
    row.evidenceUnits = Math.max(row.evidenceUnits, 2);
    row.evidenceInPack = 1;
  } else {
    row.evidenceInPack = 0;
  }
  row.coverage = coverage;
}

const SOURCES = [
  { lane: 'longmemeval-s', record: 'r', recordSha256: 'a', fixture: 'f', fixtureSha256: 'b', derivedBy: 'd' },
  { lane: 'locomo10', record: 'r', recordSha256: 'a', fixture: 'f', fixtureSha256: 'b', derivedBy: 'd' },
];

const ONE_ROW: EcRow = {
  lane: 'longmemeval-s',
  stratum: 'multi-session',
  answerable: true,
  evidenceUnits: 2,
  evidenceInPack: 1,
  unresolvedEvidence: 0,
  coverage: 'partial',
  retrieved: true,
  correct: false,
  goldChars: 3,
  packUnits: 1,
  packChars: 10,
  maxChars: 100,
};

describe('the committed R388 record', () => {
  it('recomputes the stored record byte for byte', () => {
    const input = { ...load(), source: source() } as unknown as EcInput;
    const stored = JSON.parse(readFileSync(RECORD, 'utf8')) as MemoryEvidenceCoverageRecord;
    checkMemoryEvidenceCoverageGate(stored, input);
    expect(stored.metric).toBe(EVIDENCE_COVERAGE_GATE_METRIC);
    expect(stored.schema).toBe(EVIDENCE_COVERAGE_GATE_SCHEMA);
    expect(stored.verdicts.replicationVerified).toBe(true);
  });

  it('splits accuracy by whether the pack carried every gold evidence unit', () => {
    const record = build();
    const lme = record.lanes['longmemeval-s'];
    expect(lme.n).toBe(500);
    expect(lme.complete).toBe(112);
    expect(lme.partial).toBe(201);
    expect(lme.none).toBe(187);
    expect(lme.completeShare).toBe(0.224);
    expect(lme.accuracyComplete).toBe(0.9643);
    expect(lme.accuracyPartial).toBe(0.2438);
    expect(lme.accuracyNone).toBe(0.0695);
    expect(lme.completeHeadroomPp).toBe(62.43);
    expect(lme.retrieved).toBe(138);
    expect(lme.retrievedComplete).toBe(71);
    expect(lme.retrievedPartial).toBe(64);
    expect(lme.accuracyRetrievedShort).toBe(0.3023);
    expect(lme.accuracyRetrievedLong).toBe(0.8316);
    expect(lme.multiEvidence).toBe(324);
    expect(lme.multiEvidenceComplete).toBe(1);
    expect(lme.strata['multi-session']?.completeShare).toBe(0.0075);
    expect(lme.strata['multi-session']?.accuracyRetrieved).toBe(0.1212);
    expect(lme.strata['knowledge-update']?.completeShare).toBe(0);
    expect(lme.strata['single-session-assistant']?.completeShare).toBe(1);

    const locomo = record.lanes.locomo10;
    expect(locomo.n).toBe(1540);
    expect(locomo.complete).toBe(1054);
    expect(locomo.completeShare).toBe(0.6844);
    expect(locomo.accuracyComplete).toBe(0.7353);
    expect(locomo.accuracyPartial).toBe(0.3673);
    expect(locomo.accuracyNone).toBe(0.1448);
    expect(locomo.completeHeadroomPp).toBe(15.8);
    expect(locomo.retrieved).toBe(536);
    expect(locomo.retrievedComplete).toBe(488);
    expect(locomo.accuracyRetrievedComplete).toBe(0.9037);
    expect(locomo.accuracyRetrievedIncomplete).toBe(0.5417);
    expect(locomo.accuracyRetrievedShort).toBe(0.6667);
    expect(locomo.accuracyRetrievedLong).toBe(0.8748);
    expect(locomo.strata['multi-hop']?.completeShare).toBe(0.2199);
    expect(locomo.strata['adversarial']?.n).toBe(446);
    expect(record.verdicts.replicationVerified).toBe(true);
  });

  it('renders deterministic lines and exposes a flipped replication flag', () => {
    const lines = memoryEvidenceCoverageGateLines(build());
    expect(lines[0]).toBe(`metric: ${EVIDENCE_COVERAGE_GATE_METRIC}`);
    expect(lines.some((line) => line.startsWith('lane longmemeval-s: n=500 complete=112'))).toBe(true);
    expect(lines.some((line) => line.startsWith('  multi-session: n=133'))).toBe(true);
    expect(lines).toContain('replicationVerified: true');

    const broken = build((input) => {
      for (const row of rowsOf(input, 'longmemeval-s')) setCoverage(row, 'complete');
    });
    expect(broken.verdicts.lmeCompleteBeatsPartial).toBe(false);
    expect(memoryEvidenceCoverageGateLines(broken)).toContain('replicationVerified: false');
  });

  it('pins the arm each full record was dispatched with', () => {
    expect(EC_ARMS['longmemeval-s']).toEqual({
      arm: 'cortex-notes-session-stem-time-hybrid',
      granularity: 'session',
      limit: 4,
      maxChars: 16_000,
    });
    expect(EC_ARMS.locomo10.arm).toBe('cortex-notes-stem-window-concise-time-hybrid');
  });
});

describe('verdicts are falsifiable one at a time', () => {
  it('flips the complete-versus-partial and headroom claims', () => {
    const flat = build((input) => {
      for (const row of input.rows) row.correct = true;
    });
    expect(flat.verdicts.lmeCompleteBeatsPartial).toBe(false);
    expect(flat.verdicts.lmeCompleteBeatsNone).toBe(false);
    expect(flat.verdicts.locomoCompleteBeatsPartial).toBe(false);
    expect(flat.verdicts.locomoCompleteBeatsNone).toBe(false);
    expect(flat.verdicts.lmeRetrievedShortAccBelowLong).toBe(false);
    expect(flat.verdicts.locomoRetrievedShortAccBelowLong).toBe(false);
    expect(flat.verdicts.locomoRetrievedIncompleteAccBelowComplete).toBe(false);

    const reverse = build((input) => {
      for (const row of rowsOf(input, 'longmemeval-s')) row.correct = row.coverage !== 'complete';
    });
    expect(reverse.verdicts.lmeCompleteBeatsPartial).toBe(false);
    expect(reverse.verdicts.lmeCompleteNearCeiling).toBe(false);
    expect(reverse.verdicts.lmeCompleteHeadroomAboveTenPp).toBe(false);

    const reverseLocomo = build((input) => {
      for (const row of rowsOf(input, 'locomo10')) row.correct = row.coverage !== 'complete';
    });
    expect(reverseLocomo.verdicts.locomoCompleteBeatsPartial).toBe(false);
    expect(reverseLocomo.verdicts.locomoCompleteHeadroomAboveTenPp).toBe(false);
  });

  it('flips partial-share, short-gold and multi-evidence claims', () => {
    const allComplete = build((input) => {
      for (const row of input.rows) setCoverage(row, 'complete');
    });
    expect(allComplete.verdicts.lmePartialShareAboveThird).toBe(false);
    expect(allComplete.verdicts.locomoMultiHopCompleteBelowQuarter).toBe(false);
    expect(allComplete.verdicts.lmeMultiSessionCompleteBelowTenth).toBe(false);
    expect(allComplete.verdicts.lmeKnowledgeUpdateCompleteBelowTenth).toBe(false);
    expect(allComplete.verdicts.lmeRetrievedPartialShareAboveQuarter).toBe(false);

    const noRetrieved = build((input) => {
      for (const row of input.rows) row.retrieved = false;
    });
    expect(noRetrieved.lanes['longmemeval-s'].retrievedPartialShare).toBeNull();
    expect(noRetrieved.lanes['longmemeval-s'].accuracyRetrievedShort).toBeNull();
    expect(noRetrieved.verdicts.lmeRetrievedPartialShareAboveQuarter).toBe(false);
    expect(noRetrieved.verdicts.lmeRetrievedShortAccBelowLong).toBe(false);
    expect(noRetrieved.verdicts.locomoRetrievedShortAccBelowLong).toBe(false);
    expect(noRetrieved.verdicts.locomoRetrievedIncompleteAccBelowComplete).toBe(false);

    const shortFixed = build((input) => {
      for (const row of input.rows) {
        if (row.retrieved && row.goldChars <= 2) row.correct = true;
        if (row.retrieved && row.goldChars > 2) row.correct = false;
      }
    });
    expect(shortFixed.verdicts.lmeRetrievedShortAccBelowLong).toBe(false);
    expect(shortFixed.verdicts.locomoRetrievedShortAccBelowLong).toBe(false);

    const singleUnit = build((input) => {
      for (const row of input.rows) {
        row.evidenceUnits = 0;
        setCoverage(row, 'none');
      }
    });
    expect(singleUnit.lanes['longmemeval-s'].multiEvidence).toBe(0);
    expect(singleUnit.verdicts.lmeMultiEvidenceShareAboveHalf).toBe(false);
    expect(singleUnit.lanes.locomo10.multiEvidenceCompleteShare).toBeNull();
    expect(singleUnit.verdicts.locomoMultiEvidenceCompleteBelowHalf).toBe(false);
  });

  it('flips the coverage-share and multi-hop claims when the matching rows change', () => {
    const noComplete = build((input) => {
      for (const row of input.rows) setCoverage(row, 'none');
    });
    expect(noComplete.verdicts.locomoCompleteShareAboveHalf).toBe(false);
    expect(noComplete.verdicts.lmeCompleteNearCeiling).toBe(false);

    const multiHopComplete = build((input) => {
      for (const row of rowsOf(input, 'locomo10', (row) => row.stratum === 'multi-hop')) {
        setCoverage(row, 'complete');
      }
    });
    expect(multiHopComplete.verdicts.locomoMultiHopCompleteBelowQuarter).toBe(false);

    const reverseIncomplete = build((input) => {
      for (const row of rowsOf(input, 'locomo10', (r) => r.retrieved && r.coverage === 'complete')) {
        row.correct = false;
      }
      for (const row of rowsOf(input, 'locomo10', (r) => r.retrieved && r.coverage !== 'complete')) {
        row.correct = true;
      }
    });
    expect(reverseIncomplete.verdicts.locomoRetrievedIncompleteAccBelowComplete).toBe(false);
  });

  it('keeps missing strata from crashing and turns their claims off', () => {
    const noStrata = build((input) => {
      input.rows = input.rows.filter(
        (row) =>
          !(
            (row.lane === 'longmemeval-s' && row.stratum === 'knowledge-update') ||
            (row.lane === 'longmemeval-s' && row.stratum === 'multi-session') ||
            (row.lane === 'locomo10' && row.stratum === 'multi-hop')
          ),
      );
    });
    expect(noStrata.lanes['longmemeval-s'].strata['knowledge-update']).toBeUndefined();
    expect(noStrata.lanes['longmemeval-s'].strata['multi-session']).toBeUndefined();
    expect(noStrata.lanes.locomo10.strata['multi-hop']).toBeUndefined();
    expect(noStrata.verdicts.lmeKnowledgeUpdateCompleteBelowTenth).toBe(false);
    expect(noStrata.verdicts.lmeMultiSessionCompleteBelowTenth).toBe(false);
    expect(noStrata.verdicts.locomoMultiHopCompleteBelowQuarter).toBe(false);
  });

  it('reports null cells and null bucket accuracy explicitly', () => {
    const input = {
      schema: EVIDENCE_COVERAGE_GATE_SCHEMA,
      source: source(),
      sources: SOURCES,
      rows: [
        { ...ONE_ROW, evidenceUnits: 0, evidenceInPack: 0, coverage: 'none', retrieved: false, correct: false },
        {
          ...ONE_ROW,
          lane: 'locomo10',
          stratum: 'single-hop',
          evidenceUnits: 2,
          evidenceInPack: 1,
          coverage: 'partial',
          retrieved: true,
          correct: true,
          goldChars: 5,
        },
      ],
      reference: ['x'],
      notes: ['y'],
    } as unknown as EcInput;
    const record = buildMemoryEvidenceCoverageGate(input);
    const lme = record.lanes['longmemeval-s'];
    expect(lme.accuracyComplete).toBeNull();
    expect(lme.accuracyPartial).toBeNull();
    expect(lme.completeHeadroomPp).toBeNull();
    expect(lme.accuracyRetrieved).toBeNull();
    expect(lme.retrievedPartialShare).toBeNull();
    expect(lme.accuracyRetrievedComplete).toBeNull();
    expect(lme.accuracyRetrievedIncomplete).toBeNull();
    expect(lme.accuracyRetrievedShort).toBeNull();
    expect(lme.accuracyRetrievedLong).toBeNull();
    expect(lme.multiEvidenceCompleteShare).toBeNull();
    const locomo = record.lanes.locomo10;
    expect(locomo.accuracyComplete).toBeNull();
    expect(locomo.accuracyNone).toBeNull();
    expect(locomo.completeHeadroomPp).toBeNull();
    expect(locomo.accuracyRetrievedShort).toBeNull();
    expect(locomo.accuracyRetrievedLong).toBe(1);
    expect(locomo.accuracyRetrievedIncomplete).toBe(1);
    expect(locomo.accuracyRetrievedComplete).toBeNull();
  });
});

describe('derivation from small adapter-valid records and fixtures', () => {
  const lmeFixture = [
    {
      question_id: 'q1',
      question_type: 'multi-session',
      question: 'which animals?',
      answer: 'zebra',
      question_date: '2023-01-02',
      haystack_sessions: [
        [
          { role: 'user', content: 'I saw a zebra at the zoo' },
          { role: 'assistant', content: 'a zebra is striped' },
        ],
        [{ role: 'user', content: 'the zebra escaped' }],
      ],
      haystack_dates: ['2023-01-01', '2023-01-02'],
      haystack_session_ids: ['s1', 's2'],
      answer_session_ids: ['s2', 'missing-session'],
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
      answer_session_ids: ['s1'],
    },
  ];
  const lmeRecord = {
    arm: 'cortex-notes-session-stem-time-hybrid',
    items: [
      { id: 'q1', pack: { rendered: '- the zebra escaped', ids: ['q1#m0001'] }, correct: true },
      { id: 'q2', pack: { rendered: '', ids: [] }, correct: false },
    ],
  };
  const locomoFixture = [
    {
      sample_id: 'c1',
      conversation: {
        speaker_a: 'A',
        speaker_b: 'B',
        session_1: [
          { speaker: 'A', dia_id: 'D1:1', text: 'my cat is red' },
          { speaker: 'B', dia_id: 'D1:2', text: 'nice cat' },
        ],
        session_1_date_time: '2023-05-01',
      },
      qa: [
        {
          question: 'what colour is the cat?',
          category: 4,
          answer: 'red',
          evidence: ['D1:1', 'D1:2', 'D9:9'],
        },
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

  it('marks evidence coverage, unresolved ids and the lexical oracle from the units', () => {
    const rows = deriveEvidenceCoverageRows(lmeRecord, lmeFixture, locomoRecord, locomoFixture);
    expect(rows).toHaveLength(4);
    expect(rows[0]).toMatchObject({
      lane: 'longmemeval-s',
      stratum: 'multi-session',
      answerable: true,
      evidenceUnits: 1,
      evidenceInPack: 1,
      unresolvedEvidence: 1,
      coverage: 'complete',
      retrieved: true,
      correct: true,
      goldChars: 5,
      packUnits: 1,
      maxChars: 16_000,
    });
    expect(rows[0]?.packChars).toBe('- the zebra escaped'.length);
    expect(rows[1]).toMatchObject({
      lane: 'longmemeval-s',
      stratum: 'knowledge-update',
      evidenceUnits: 1,
      evidenceInPack: 0,
      coverage: 'none',
      retrieved: false,
      correct: false,
    });
    expect(rows[2]).toMatchObject({
      lane: 'locomo10',
      stratum: 'single-hop',
      answerable: true,
      evidenceUnits: 2,
      evidenceInPack: 1,
      unresolvedEvidence: 1,
      coverage: 'partial',
      retrieved: true,
      correct: true,
      maxChars: 4_000,
    });
    expect(rows[3]).toMatchObject({
      lane: 'locomo10',
      stratum: 'adversarial',
      answerable: false,
      evidenceUnits: 1,
      evidenceInPack: 0,
      coverage: 'none',
      retrieved: false,
    });
  });

  it('refuses a record from another arm, without items, with a foreign pack id or a malformed item', () => {
    expect(() => deriveLongMemEvalEvidenceRows({ arm: 'other', items: [] }, lmeFixture)).toThrow(
      /is not the gate's arm/,
    );
    expect(() => deriveLocomoEvidenceRows({}, locomoFixture)).toThrow(/no items list/);
    expect(() => deriveLocomoEvidenceRows({ arm: 'other', items: [] }, locomoFixture)).toThrow(
      /is not the gate's arm/,
    );
    expect(() =>
      deriveLongMemEvalEvidenceRows(
        { arm: lmeRecord.arm, items: [{ id: 'q1', pack: { rendered: 'x', ids: [1] } }] },
        lmeFixture,
      ),
    ).toThrow(/is malformed/);
    expect(() =>
      deriveLongMemEvalEvidenceRows({ arm: lmeRecord.arm, items: [{ id: 'q1', pack: { rendered: 1, ids: [] } }] }, lmeFixture),
    ).toThrow(/is malformed/);
    expect(() =>
      deriveLongMemEvalEvidenceRows(
        { arm: lmeRecord.arm, items: [{ id: 'missing', pack: { rendered: '', ids: [] } }] },
        lmeFixture,
      ),
    ).toThrow(/is not in the fixture/);
    expect(() =>
      deriveLocomoEvidenceRows(
        { arm: locomoRecord.arm, items: [{ id: 'missing', pack: { rendered: '', ids: [] } }] },
        locomoFixture,
      ),
    ).toThrow(/is not in the fixture/);
    expect(() =>
      deriveLongMemEvalEvidenceRows(
        { arm: lmeRecord.arm, items: [{ id: 'q1', pack: { rendered: '', ids: ['other#m0000'] } }] },
        lmeFixture,
      ),
    ).toThrow(/does not belong to task/);
    expect(() =>
      deriveLongMemEvalEvidenceRows(
        { arm: lmeRecord.arm, items: [{ id: 'q1', pack: { rendered: '', ids: ['q1#mabc'] } }] },
        lmeFixture,
      ),
    ).toThrow(/carries no chunk index/);
    expect(deriveLocomoEvidenceRows({ arm: locomoRecord.arm, items: [] }, locomoFixture)).toEqual([]);
  });
});

describe('input validation and refusal branches', () => {
  it('refuses a malformed input envelope, source or list', () => {
    expect(() =>
      buildMemoryEvidenceCoverageGate(null as unknown as EcInput),
    ).toThrow(/input must be an object/);
    rejects((input) => {
      input['schema'] = 'other';
    });
    const noSource = load() as unknown as Record<string, unknown>;
    expect(() => validateEvidenceCoverageInput({ ...noSource, source: undefined })).toThrow(
      /source must carry path and sha256/,
    );
    const withSource = { ...(load() as unknown as Record<string, unknown>), source: source() };
    expect(() => validateEvidenceCoverageInput({ ...withSource, sources: [] })).toThrow(
      /sources must be a non-empty list/,
    );
    expect(() => validateEvidenceCoverageInput({ ...withSource, sources: [null] })).toThrow(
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

  it('refuses malformed rows and inconsistent coverage', () => {
    const withSource = { ...(load() as unknown as Record<string, unknown>), source: source() };
    expect(() => validateEvidenceCoverageInput({ ...withSource, rows: [] })).toThrow(
      /rows must be a non-empty list/,
    );
    expect(() => validateEvidenceCoverageInput({ ...withSource, rows: [null] })).toThrow(
      /row 0 must be an object/,
    );
    rejects((input) => {
      input.rows[0]!.lane = 'nope';
    });
    rejects((input) => {
      input.rows[0]!.stratum = 'nope';
    });
    rejects((input) => {
      input.rows[0]!.retrieved = 'yes';
    });
    rejects((input) => {
      input.rows[0]!.correct = 'yes';
    });
    rejects((input) => {
      input.rows[0]!.evidenceUnits = -1;
    });
    rejects((input) => {
      input.rows[0]!.evidenceInPack = 1.5;
    });
    rejects((input) => {
      input.rows[0]!.unresolvedEvidence = -1;
    });
    rejects((input) => {
      input.rows[0]!.goldChars = -1;
    });
    rejects((input) => {
      input.rows[0]!.packUnits = 1.5;
    });
    rejects((input) => {
      input.rows[0]!.packChars = -1;
    });
    rejects((input) => {
      input.rows[0]!.maxChars = 0;
    });
    rejects((input) => {
      input.rows[0]!.evidenceUnits = 1;
      input.rows[0]!.evidenceInPack = 2;
      input.rows[0]!.coverage = 'complete';
    });
    rejects((input) => {
      input.rows[0]!.coverage = 'nope';
    });
    rejects((input) => {
      input.rows[0]!.evidenceUnits = 2;
      input.rows[0]!.evidenceInPack = 2;
      input.rows[0]!.coverage = 'partial';
    });
  });

  it('refuses missing lanes, empty lanes and lanes with no answerable row', () => {
    const onlyLme = load();
    onlyLme.rows = onlyLme.rows.filter((row) => row.lane === 'longmemeval-s');
    expect(() =>
      buildMemoryEvidenceCoverageGate({ ...onlyLme, source: source() } as unknown as EcInput),
    ).toThrow(/lane 'locomo10' has no rows/);

    const noAnswerable = load();
    noAnswerable.rows = noAnswerable.rows.filter(
      (row) => !(row.lane === 'locomo10' && row.answerable),
    );
    expect(() =>
      buildMemoryEvidenceCoverageGate({ ...noAnswerable, source: source() } as unknown as EcInput),
    ).toThrow(/lane 'locomo10' has no answerable rows/);

    const noSource = load();
    noSource.sources = noSource.sources.filter((entry) => entry.lane === 'longmemeval-s');
    expect(() =>
      buildMemoryEvidenceCoverageGate({ ...noSource, source: source() } as unknown as EcInput),
    ).toThrow(/sources must include every lane/);
  });

  it('checks schema and recomputation drift', () => {
    const input = { ...load(), source: source() } as unknown as EcInput;
    const record = buildMemoryEvidenceCoverageGate(input);
    expect(() => checkMemoryEvidenceCoverageGate({ ...record, schema: 'x' }, input)).toThrow(
      /record schema mismatch/,
    );
    expect(() => checkMemoryEvidenceCoverageGate({ ...record, notes: ['changed'] }, input)).toThrow(
      /does not recompute/,
    );
    expect(() =>
      checkMemoryEvidenceCoverageGate(null as unknown as MemoryEvidenceCoverageRecord, input),
    ).toThrow(/record schema mismatch/);
  });
});
