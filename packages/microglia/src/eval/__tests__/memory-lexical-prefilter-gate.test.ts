import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  PREFILTER_CONFIG,
  type MemoryLexicalPrefilterRecord,
  PREFILTER_GATE_METRIC,
  PREFILTER_GATE_SCHEMA,
  PREFILTER_KS,
  buildMemoryLexicalPrefilterGate,
  checkMemoryLexicalPrefilterGate,
  derivePrefilterRow,
  derivePrefilterRows,
  memoryLexicalPrefilterLines,
  prefilterChunkIndexOf,
  prefilterRefsInChunks,
  prefilterSourceOf,
  type PrefilterInput,
  type PrefilterKRow,
  type PrefilterRow,
} from '../memory-lexical-prefilter-gate.js';
import { CORTEX_WINDOW_CHARS, laneChunks } from '../memory-lane-cortex-arm.js';
import { locomoTasks } from '../memory-lane-adapters.js';

const LME_FIXTURE = resolve(__dirname, '../../../../../eval/fixtures/lanes/longmemeval-oracle-sample.json');
const LOCOMO_FIXTURE = resolve(__dirname, '../../../../../eval/fixtures/lanes/locomo-sample.json');
const SHA = 'a'.repeat(64);

function reading(k: number, overrides: Partial<PrefilterKRow> = {}): PrefilterKRow {
  return {
    k,
    hits: Math.min(k, 5),
    candidateChars: 100,
    coveredRefs: 1,
    complete: false,
    ...overrides,
  };
}

function row(lane: PrefilterRow['lane'], taskId: string, overrides: Partial<PrefilterRow> = {}): PrefilterRow {
  return {
    lane,
    taskId,
    chunkCount: 5,
    chunkChars: 500,
    evidenceRefs: 1,
    fullCoveredRefs: 1,
    readings: PREFILTER_KS.map((k) => reading(k)),
    ...overrides,
  };
}

function baseInput(rows: readonly PrefilterRow[] = [row('longmemeval-s', 't1'), row('locomo10', 't2')]): PrefilterInput {
  return {
    schema: PREFILTER_GATE_SCHEMA,
    metric: PREFILTER_GATE_METRIC,
    source: { path: 'eval/fixtures/memory-lexical-prefilter-gate.json', sha256: SHA },
    config: { ...PREFILTER_CONFIG, ks: [...PREFILTER_KS] },
    lanes: [
      { lane: 'longmemeval-s', fixture: { sha256: 'b'.repeat(64), tasks: 500 } },
      { lane: 'locomo10', fixture: { sha256: 'c'.repeat(64), tasks: 1986 } },
    ],
    rows,
    reference: ['ref'],
    notes: ['note'],
  };
}

function build(overrides: Partial<PrefilterInput> = {}): ReturnType<typeof buildMemoryLexicalPrefilterGate> {
  return buildMemoryLexicalPrefilterGate({ ...baseInput(), ...overrides }, SHA);
}

function mutateInput(fn: (draft: Record<string, any>) => void): void {
  const draft = JSON.parse(JSON.stringify(baseInput())) as Record<string, any>;
  fn(draft);
  buildMemoryLexicalPrefilterGate(draft as PrefilterInput, SHA);
}

describe('memory lexical-prefilter gate', () => {
  it('derives sample rows for both lanes and builds a recomputable record', async () => {
    const lmeText = readFileSync(LME_FIXTURE, 'utf8');
    const locomoText = readFileSync(LOCOMO_FIXTURE, 'utf8');
    const lmeRows = await derivePrefilterRows('longmemeval-s', lmeText, PREFILTER_CONFIG);
    const locomoRows = await derivePrefilterRows('locomo10', locomoText, PREFILTER_CONFIG);
    expect(lmeRows).toHaveLength(6);
    expect(locomoRows).toHaveLength(5);
    for (const row of [...lmeRows, ...locomoRows]) {
      expect(row.readings.map((entry) => entry.k)).toEqual([...PREFILTER_KS]);
      expect(row.chunkCount).toBeGreaterThan(0);
      expect(row.chunkChars).toBeGreaterThan(0);
      expect(row.readings.every((entry) => entry.hits <= entry.k)).toBe(true);
    }
    const input = baseInput([...lmeRows, ...locomoRows]);
    input.lanes[0]!.fixture = { sha256: prefilterSourceOf('x', lmeText).sha256, tasks: lmeRows.length };
    input.lanes[1]!.fixture = { sha256: prefilterSourceOf('x', locomoText).sha256, tasks: locomoRows.length };
    const record = buildMemoryLexicalPrefilterGate(input, SHA);
    expect(record.verdicts.replicationVerified).toBe(true);
    expect(record.limitations.length).toBeGreaterThan(0);
    const lines = memoryLexicalPrefilterLines(record);
    expect(lines.filter((line) => line.includes('k='))).toHaveLength(8);
    expect(lines.at(-1)).toContain('replicationVerified=true');
    expect(JSON.stringify(buildMemoryLexicalPrefilterGate(input, SHA))).toBe(JSON.stringify(record));
    checkMemoryLexicalPrefilterGate(record, input, SHA);
    expect(prefilterSourceOf('x', 'abc').sha256).toHaveLength(64);
  });

  it('reads the spike fixture details: window chunks cover every gold ref and shortlist stays bounded', async () => {
    const lmeText = readFileSync(LME_FIXTURE, 'utf8');
    const rows = await derivePrefilterRows('longmemeval-s', lmeText, PREFILTER_CONFIG);
    const first = rows[0]!;
    expect(first.lane).toBe('longmemeval-s');
    expect(first.fullCoveredRefs).toBe(first.evidenceRefs);
    expect(first.readings.every((entry) => entry.candidateChars <= first.chunkChars)).toBe(true);
    expect(first.readings.every((entry) => entry.complete === false || entry.complete === true)).toBe(true);
  });

  it('parses chunk ids and refuses bad ones', () => {
    expect(prefilterChunkIndexOf('conv-1', 'conv-1#m0002')).toBe(2);
    expect(() => prefilterChunkIndexOf('conv-1', 'conv-2#m0002')).toThrow('names no chunk');
    expect(() => prefilterChunkIndexOf('conv-1', 'conv-1#mcast')).toThrow('names no chunk');
    expect(() => prefilterChunkIndexOf('conv-1', 'conv-1#m-1')).toThrow('names no chunk');
  });

  it('collects refs per chunk and refuses an out-of-range chunk', () => {
    const chunks = [
      { statement: 'a', turns: [0, 1] },
      { statement: 'b', turns: [2] },
    ];
    expect([...prefilterRefsInChunks(chunks, [0, 1], (turn) => `d${turn}`)]).toEqual(['d0', 'd1', 'd2']);
    expect(() => prefilterRefsInChunks(chunks, [2], (turn) => `d${turn}`)).toThrow('out of range');
  });

  it('refuses a granularity other than window', async () => {
    const locomoText = readFileSync(LOCOMO_FIXTURE, 'utf8');
    const task = locomoTasks(JSON.parse(locomoText) as unknown)[0]!;
    await expect(
      derivePrefilterRow('locomo10', task, { ...PREFILTER_CONFIG, granularity: 'turn' as 'window' }),
    ).rejects.toThrow('granularity must be window');
    const rowWithStemmingOff = await derivePrefilterRow('locomo10', task, {
      ...PREFILTER_CONFIG,
      stemming: false,
      windowChars: CORTEX_WINDOW_CHARS,
      ks: [1],
    });
    expect(rowWithStemmingOff.readings).toHaveLength(1);
    expect(laneChunks(task, 'window', true).length).toBe(rowWithStemmingOff.chunkCount);
  });

  it('summarizes an empty-evidence row and a zero-character row without dividing by zero', () => {
    const empty = row('longmemeval-s', 'e', {
      evidenceRefs: 0,
      fullCoveredRefs: 0,
      chunkChars: 0,
      readings: PREFILTER_KS.map((k) => reading(k, { coveredRefs: 0, candidateChars: 0 })),
    });
    const normal = row('locomo10', 'n', {
      evidenceRefs: 0,
      fullCoveredRefs: 0,
      readings: PREFILTER_KS.map((k) => reading(k, { coveredRefs: 0 })),
    });
    const record = build({ rows: [empty, normal] });
    const lme = record.lanes.find((lane) => lane.lane === 'longmemeval-s')!;
    const locomo = record.lanes.find((lane) => lane.lane === 'locomo10')!;
    expect(lme.applicable).toBe(0);
    expect(lme.ks.every((entry) => entry.coverage === 0 && entry.charShare === 0)).toBe(true);
    expect(locomo.ks[0]!.coverage).toBe(0);
    expect(locomo.fullCoverage).toBe(0);
  });

  it('refuses a lane with no rows and a row with a missing k reading', () => {
    expect(() =>
      build({ rows: [row('longmemeval-s', 't1'), row('longmemeval-s', 't2')] }),
    ).toThrow("lane 'locomo10' has no rows");
    expect(() =>
      build({
        rows: [
          row('longmemeval-s', 't1', { readings: [reading(4)] }),
          row('locomo10', 't2'),
        ],
      }),
    ).toThrow('carries no reading for k=8');
  });

  it('flips the monotone and bound verdicts on perturbed rows', () => {
    const decreasing = build({
      rows: [
        row('longmemeval-s', 't1', {
          readings: PREFILTER_KS.map((k, index) => reading(k, { coveredRefs: index === 0 ? 1 : 0, complete: index === 0 })),
        }),
        row('locomo10', 't2'),
      ],
    });
    expect(decreasing.verdicts.coverageNonDecreasing).toBe(false);
    expect(decreasing.verdicts.replicationVerified).toBe(false);
    const overHits = build({
      rows: [
        row('longmemeval-s', 't1', { readings: PREFILTER_KS.map((k) => reading(k, { hits: k + 1 })) }),
        row('locomo10', 't2'),
      ],
    });
    expect(overHits.verdicts.hitsBounded).toBe(false);
    expect(overHits.verdicts.replicationVerified).toBe(false);
    const overChars = build({
      rows: [
        row('longmemeval-s', 't1', { readings: PREFILTER_KS.map((k) => reading(k, { candidateChars: 501 })) }),
        row('locomo10', 't2'),
      ],
    });
    expect(overChars.verdicts.charsBounded).toBe(false);
    const missingFull = build({
      rows: [
        row('longmemeval-s', 't1', {
          evidenceRefs: 100,
          fullCoveredRefs: 90,
          readings: PREFILTER_KS.map((k) => reading(k, { coveredRefs: 90 })),
        }),
        row('locomo10', 't2'),
      ],
    });
    expect(missingFull.verdicts.fullPoolCoverageAboveNinetyNine).toBe(false);
    const charDecreasing = build({
      rows: [
        row('longmemeval-s', 't1', {
          readings: PREFILTER_KS.map((k, index) => reading(k, { candidateChars: index === 0 ? 500 : 100 })),
        }),
        row('locomo10', 't2'),
      ],
    });
    expect(charDecreasing.verdicts.charShareNonDecreasing).toBe(false);
    const completeDecreasing = build({
      rows: [
        row('longmemeval-s', 't1', {
          readings: PREFILTER_KS.map((k, index) => reading(k, { complete: index === 0 })),
        }),
        row('locomo10', 't2'),
      ],
    });
    expect(completeDecreasing.verdicts.completeNonDecreasing).toBe(false);
  });

  it('rejects tampered records and schema changes', () => {
    const record = build();
    expect(() =>
      checkMemoryLexicalPrefilterGate({ ...record, metric: 'tampered' }, baseInput(), SHA),
    ).toThrow('does not recompute');
    expect(() =>
      checkMemoryLexicalPrefilterGate(null as never, baseInput(), SHA),
    ).toThrow('record schema mismatch');
  });

  it('refuses malformed inputs field by field', () => {
    expect(() => buildMemoryLexicalPrefilterGate(null as never, SHA)).toThrow('input must be an object');
    expect(() => mutateInput((draft) => { draft.schema = 'bad'; })).toThrow('schema must be');
    expect(() => mutateInput((draft) => { draft.metric = ''; })).toThrow('metric must be a non-empty string');
    expect(() => mutateInput((draft) => { draft.source = null; })).toThrow('source must be an object');
    expect(() => mutateInput((draft) => { draft.source.path = ''; })).toThrow('source.path must be a non-empty string');
    expect(() => mutateInput((draft) => { draft.source.sha256 = 'b'.repeat(64); })).toThrow('source.sha256 does not match');
    expect(() => mutateInput((draft) => { draft.config = null; })).toThrow('config must be an object');
    expect(() => mutateInput((draft) => { draft.config.granularity = 'turn'; })).toThrow('config.granularity must be window');
    expect(() => mutateInput((draft) => { draft.config.windowChars = 0; })).toThrow('windowChars must be a positive integer');
    expect(() => mutateInput((draft) => { draft.config.stemming = 'yes'; })).toThrow('stemming and config.time must be booleans');
    expect(() => mutateInput((draft) => { draft.config.ks = []; })).toThrow('strictly increasing positive integers');
    expect(() => mutateInput((draft) => { draft.config.ks = [0]; })).toThrow('strictly increasing positive integers');
    expect(() => mutateInput((draft) => { draft.config.ks = [8, 4]; })).toThrow('strictly increasing positive integers');
    expect(() => mutateInput((draft) => { draft.lanes = []; })).toThrow('lanes must be a non-empty list');
    expect(() => mutateInput((draft) => { draft.lanes[0] = null; })).toThrow('lane 0 must be an object');
    expect(() => mutateInput((draft) => { draft.lanes[0].lane = 'bogus'; })).toThrow('lane 0 has unknown lane');
    expect(() => mutateInput((draft) => { draft.lanes[0].fixture = {}; })).toThrow('lane 0.fixture must carry');
    expect(() => mutateInput((draft) => { draft.lanes[0].fixture.tasks = 0; })).toThrow('lane 0.fixture must carry');
    expect(() => mutateInput((draft) => { draft.lanes[1].lane = 'longmemeval-s'; })).toThrow('lanes must include every prefilter lane');
    expect(() => mutateInput((draft) => { draft.rows = []; })).toThrow('rows must be a non-empty list');
    expect(() => mutateInput((draft) => { draft.rows[0] = null; })).toThrow('row 0 must be an object');
    expect(() => mutateInput((draft) => { draft.rows[0].lane = 'bogus'; })).toThrow('row 0 has unknown lane');
    expect(() => mutateInput((draft) => { draft.rows[0].taskId = ''; })).toThrow('row 0.taskId must be a non-empty string');
    expect(() => mutateInput((draft) => { draft.rows[0].chunkChars = -1; })).toThrow('row 0.chunkChars must be a non-negative integer');
    expect(() => mutateInput((draft) => { draft.rows[0].fullCoveredRefs = 2; })).toThrow('covers more refs than it names');
    expect(() => mutateInput((draft) => { draft.rows[0].readings = []; })).toThrow('row 0.readings must be a non-empty list');
    expect(() => mutateInput((draft) => { draft.rows[0].readings[0] = null; })).toThrow('row 0.readings[0] must be an object');
    expect(() => mutateInput((draft) => { draft.rows[0].readings[0].k = -1; })).toThrow('readings[0].k must be a non-negative integer');
    expect(() => mutateInput((draft) => { draft.rows[0].readings[0].complete = 'yes'; })).toThrow('readings[0].complete must be a boolean');
    expect(() => mutateInput((draft) => { draft.reference = [1]; })).toThrow('reference must be a list of strings');
    expect(() => mutateInput((draft) => { draft.notes = 'x'; })).toThrow('notes must be a list of strings');
  });

  it('uses the default metric when the input names none', () => {
    const input = baseInput();
    const record = buildMemoryLexicalPrefilterGate({ ...input, metric: undefined }, SHA);
    expect(record.metric).toBe(PREFILTER_GATE_METRIC);
  });

  it('recomputes the committed full-split fixture and record byte for byte', () => {
    const fixturePath = resolve(__dirname, '../../../../../eval/fixtures/memory-lexical-prefilter-gate.json');
    const fixtureText = readFileSync(fixturePath, 'utf8');
    const stored = JSON.parse(fixtureText) as PrefilterInput;
    const input: PrefilterInput = {
      ...stored,
      source: { path: 'eval/fixtures/memory-lexical-prefilter-gate.json', sha256: createHash('sha256').update(fixtureText, 'utf8').digest('hex') },
    };
    const record = JSON.parse(
      readFileSync(resolve(__dirname, '../../../../../eval/results/poc-memory-lexical-prefilter-r392.json'), 'utf8'),
    ) as MemoryLexicalPrefilterRecord;
    checkMemoryLexicalPrefilterGate(record, input, input.source.sha256);
    expect(record.lanes[0]!.tasks).toBe(500);
    expect(record.lanes[1]!.tasks).toBe(1986);
    expect(record.lanes[0]!.meanChunks).toBe(383.662);
    expect(record.lanes[1]!.meanChunks).toBe(85.6047);
    expect(record.lanes[0]!.fullCoverage).toBe(1);
    expect(record.lanes[1]!.fullCoverage).toBe(0.9968);
    expect(record.lanes[0]!.ks.map((entry) => entry.coverage)).toEqual([0.7648, 0.8639, 0.9241, 0.9652]);
    expect(record.lanes[1]!.ks.map((entry) => entry.coverage)).toEqual([0.702, 0.7829, 0.8504, 0.9115]);
    expect(record.lanes[0]!.ks.map((entry) => entry.charShare)).toEqual([0.0103, 0.0226, 0.0479, 0.0969]);
    expect(record.lanes[1]!.ks.map((entry) => entry.charShare)).toEqual([0.052, 0.1036, 0.2054, 0.4049]);
    expect(record.verdicts).toEqual({
      coverageNonDecreasing: true,
      completeNonDecreasing: true,
      charShareNonDecreasing: true,
      hitsBounded: true,
      charsBounded: true,
      fullPoolCoverageAboveNinetyNine: true,
      replicationVerified: true,
    });
  });

  it('refuses two identical lanes and one lane only at manifest level', () => {
    expect(() => build({ lanes: [baseInput().lanes[0]!, baseInput().lanes[0]!] })).toThrow('include every prefilter lane');
    expect(() => build({ lanes: [] })).toThrow('lanes must be a non-empty list');
  });
});
