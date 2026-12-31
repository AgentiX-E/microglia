import { describe, expect, it } from 'vitest';
import {
  LME_WRITE_INDEX_FIXTURE_SCHEMA,
  LME_WRITE_INDEX_METRIC,
  LME_WRITE_INDEX_SCHEMA,
  WRITE_INDEX_FIXTURE_REL,
  WRITE_INDEX_GATES,
  WRITE_INDEX_GRANULARITIES,
  WRITE_INDEX_LIMITATIONS,
  WRITE_INDEX_MODEL,
  WRITE_INDEX_WINDOW_CHARS,
  buildWriteIndexRecord,
  checkWriteIndexRecord,
  deriveWriteIndexFixture,
  targetedCoverageIds,
  validateWriteIndexFixture,
  writeIndexLines,
  type WriteIndexFixture,
  type WriteIndexPopulationRow,
  type WriteIndexRecord,
  type WriteIndexSource,
} from '../longmemeval-write-index-feasibility.js';
import { laneChunkItems } from '../memory-lane-cortex-arm.js';
import { longMemEvalTasks } from '../memory-lane-adapters.js';

const SOURCE: WriteIndexSource = { path: WRITE_INDEX_FIXTURE_REL, sha256: 'd'.repeat(64) };

const REAL_ROWS: readonly WriteIndexPopulationRow[] = [
  { granularity: 'turn', units: 246750, chars: 256007309, subsetUnits: 10665, subsetChars: 11228352 },
  { granularity: 'window', units: 191831, chars: 256062228, subsetUnits: 8369, subsetChars: 11230648 },
  { granularity: 'session', units: 23854, chars: 256230205, subsetUnits: 1006, subsetChars: 11238011 },
];

function fixtureOf(rows: readonly WriteIndexPopulationRow[] = REAL_ROWS): WriteIndexFixture {
  return {
    schema: LME_WRITE_INDEX_FIXTURE_SCHEMA,
    dataset: {
      name: 'LongMemEval-S (cleaned release, 500-task official split)',
      tasks: 500,
      releaseSha256: 'a'.repeat(64),
    },
    provenance: {
      releaseSha256: 'a'.repeat(64),
      residualPath: 'eval/fixtures/longmemeval-residual-ledger.json',
      residualSha256: 'b'.repeat(64),
    },
    subsetTasks: 22,
    rows,
  };
}

function rawFixture(): Record<string, unknown> {
  return JSON.parse(JSON.stringify(fixtureOf())) as Record<string, unknown>;
}

describe('write-index pricing constants', () => {
  it('registers the three granularities in order and prices the rate card default model', () => {
    expect(WRITE_INDEX_GRANULARITIES).toEqual(['turn', 'window', 'session']);
    expect(WRITE_INDEX_MODEL).toBe('deepseek-flash');
    expect(WRITE_INDEX_WINDOW_CHARS).toBe(1600);
    expect(WRITE_INDEX_FIXTURE_REL).toBe('eval/fixtures/longmemeval-write-index-r505.json');
    expect(WRITE_INDEX_GATES).toEqual({ armCeilingCny: 6, pilotCeilingCny: 6, ceilingPp: 4.4 });
    expect(WRITE_INDEX_LIMITATIONS).toHaveLength(8);
  });
});

describe('write-index fixture validation', () => {
  it('accepts a registered fixture and returns its typed shape', () => {
    const validated = validateWriteIndexFixture(rawFixture());
    expect(validated).toEqual(fixtureOf());
  });

  it('rejects a non-object fixture and a wrong schema', () => {
    expect(() => validateWriteIndexFixture([])).toThrow('fixture must be an object');
    expect(() => validateWriteIndexFixture({ ...rawFixture(), schema: 'other/1' })).toThrow('schema must be');
  });

  it('rejects malformed dataset, provenance and counts', () => {
    expect(() => validateWriteIndexFixture({ ...rawFixture(), dataset: null })).toThrow('dataset must be an object');
    expect(() => validateWriteIndexFixture({ ...rawFixture(), provenance: 7 })).toThrow('provenance must be an object');
    const badTasks = rawFixture();
    (badTasks['dataset'] as Record<string, unknown>)['tasks'] = 0;
    expect(() => validateWriteIndexFixture(badTasks)).toThrow('dataset.tasks must be an integer >= 1');
    const badSubset = { ...rawFixture(), subsetTasks: 1.5 };
    expect(() => validateWriteIndexFixture(badSubset)).toThrow('subsetTasks must be an integer >= 1');
    const tooMany = { ...rawFixture(), subsetTasks: 501 };
    expect(() => validateWriteIndexFixture(tooMany)).toThrow('subsetTasks cannot exceed dataset.tasks');
  });

  it('rejects malformed rows, wrong order and impossible subset counts', () => {
    expect(() => validateWriteIndexFixture({ ...rawFixture(), rows: 'none' })).toThrow('rows must be an array');
    const short = rawFixture();
    (short['rows'] as unknown[]).pop();
    expect(() => validateWriteIndexFixture(short)).toThrow('must carry 3 granularity rows');
    const nonRow = rawFixture();
    (nonRow['rows'] as unknown[])[0] = 'turn';
    expect(() => validateWriteIndexFixture(nonRow)).toThrow('row must be an object');
    const swapped = rawFixture();
    (swapped['rows'] as Record<string, unknown>[])[0]!['granularity'] = 'session';
    expect(() => validateWriteIndexFixture(swapped)).toThrow('row 0 must be turn');
    const badUnits = rawFixture();
    (badUnits['rows'] as Record<string, unknown>[])[0]!['units'] = 0;
    expect(() => validateWriteIndexFixture(badUnits)).toThrow('row.units must be an integer >= 1');
    const overUnits = rawFixture();
    (overUnits['rows'] as Record<string, unknown>[])[0]!['subsetUnits'] = 10_000_000;
    expect(() => validateWriteIndexFixture(overUnits)).toThrow('row.subsetUnits cannot exceed row.units');
    const overChars = rawFixture();
    (overChars['rows'] as Record<string, unknown>[])[0]!['subsetChars'] = 10_000_000_000;
    expect(() => validateWriteIndexFixture(overChars)).toThrow('row.subsetChars cannot exceed row.chars');
    const emptyName = rawFixture();
    (emptyName['dataset'] as Record<string, unknown>)['name'] = '';
    expect(() => validateWriteIndexFixture(emptyName)).toThrow('dataset.name must be a non-empty string');
  });
});

describe('write-index record', () => {
  it('prices the 500-task population and the 22-task pilot at the off-peak rate card', () => {
    const record = buildWriteIndexRecord(fixtureOf(), SOURCE);
    expect(record.schema).toBe(LME_WRITE_INDEX_SCHEMA);
    expect(record.metric).toBe(LME_WRITE_INDEX_METRIC);
    expect(record.source).toEqual(SOURCE);
    expect(record.subsetTasks).toBe(22);
    expect(record.gates).toEqual(WRITE_INDEX_GATES);
    expect(record.cost).toEqual({ calls: 0, cny: 0 });
    const [turn, window, session] = record.rows;
    expect(turn).toMatchObject({
      granularity: 'turn',
      meanCharsPerUnit: 1037.52,
      promptTokens: 93_611_828,
      outputTokens: 63_168_000,
      usd: 51.9426,
      cny: 373.9867,
      inputFloorCny: 101.101,
      subsetPromptTokens: 4_086_888,
      subsetOutputTokens: 2_730_240,
      subsetUsd: 2.2512,
      subsetCny: 16.2086,
      cnyPerTask: 0.748,
      subsetCnyPerTask: 0.7368,
      affordableFull: false,
      pilotFits: false,
    });
    expect(window).toMatchObject({ cny: 306.1476, inputFloorCny: 93.9982, subsetCny: 13.3726 });
    expect(session).toMatchObject({
      meanCharsPerUnit: 10741.6,
      promptTokens: 66_920_032,
      outputTokens: 6_106_624,
      usd: 13.702,
      cny: 98.6544,
      inputFloorCny: 72.2736,
      subsetPromptTokens: 2_930_223,
      subsetOutputTokens: 257_536,
      subsetUsd: 0.5941,
      subsetCny: 4.2775,
      cnyPerTask: 0.1973,
      subsetCnyPerTask: 0.1944,
      affordableFull: false,
      pilotFits: true,
    });
  });

  it('recommends the session pilot only because the full arm misses the ceiling', () => {
    const { verdict } = buildWriteIndexRecord(fixtureOf(), SOURCE);
    expect(verdict).toMatchObject({
      cheapestFull: 'session',
      cheapestFullCny: 98.6544,
      cheapestInputFloorCny: 72.2736,
      ceilingMultiple: 16.44,
      inputFloorMultiple: 12.05,
      costPerCeilingPpCny: 22.42,
      fullFitsCeiling: false,
      pilotGranularity: 'session',
      pilotCny: 4.2775,
      pilotFitsCeiling: true,
      pilotRecommended: true,
      dispatchRecommended: false,
    });
    expect(verdict.reason).toContain('cheapest full-population index is session at CNY 98.6544 (16.44x the CNY 6 arm ceiling');
    expect(verdict.reason).toContain('the 22-task pilot at that granularity costs CNY 4.2775 and fits true');
    expect(verdict.reason).toContain('full fits false; pilot recommended true; no paid arm dispatched');
  });

  it('marks an affordable full arm and withholds the pilot recommendation', () => {
    const rows: WriteIndexPopulationRow[] = [
      { granularity: 'turn', units: 100, chars: 40000, subsetUnits: 22, subsetChars: 8800 },
      { granularity: 'window', units: 100, chars: 40000, subsetUnits: 22, subsetChars: 8800 },
      { granularity: 'session', units: 400, chars: 40000, subsetUnits: 1, subsetChars: 10000 },
    ];
    const record = buildWriteIndexRecord(fixtureOf(rows), SOURCE);
    expect(record.rows[0]).toMatchObject({ usd: 0.0187, cny: 0.1346, inputFloorCny: 0.0238, affordableFull: true, pilotFits: true });
    expect(record.rows[2]).toMatchObject({ usd: 0.0701, cny: 0.5047, subsetUsd: 0.0005, subsetCny: 0.0036 });
    // equal cny and equal units across turn and window: registration order keeps turn
    expect(record.rows[1]!.cny).toBe(record.rows[0]!.cny);
    expect(record.rows[0]!.units).toBe(record.rows[1]!.units);
    expect(record.verdict.cheapestFull).toBe('turn');
    expect(record.verdict.pilotGranularity).toBe('turn');
    expect(record.verdict.fullFitsCeiling).toBe(true);
    expect(record.verdict.pilotRecommended).toBe(false);
    expect(record.verdict.ceilingMultiple).toBe(0.02);
  });

  it('prefers fewer write units when two granularities price to the same CNY', () => {
    const rows: WriteIndexPopulationRow[] = [
      { granularity: 'turn', units: 100, chars: 40000, subsetUnits: 22, subsetChars: 8800 },
      { granularity: 'window', units: 50, chars: 268800, subsetUnits: 22, subsetChars: 8800 },
      { granularity: 'session', units: 80, chars: 400000, subsetUnits: 22, subsetChars: 8800 },
    ];
    const record = buildWriteIndexRecord(fixtureOf(rows), SOURCE);
    expect(record.rows[0]!.cny).toBe(0.1346);
    expect(record.rows[1]!.cny).toBe(0.1346);
    expect(record.rows[1]!.units).toBe(50);
    expect(record.verdict.cheapestFull).toBe('window');
  });

  it('withholds the pilot when even the targeted bill exceeds the pilot ceiling', () => {
    const rows: WriteIndexPopulationRow[] = REAL_ROWS.map((row) => ({ ...row, subsetChars: row.subsetChars * 20 }));
    const { verdict } = buildWriteIndexRecord(fixtureOf(rows), SOURCE);
    expect(verdict.pilotFitsCeiling).toBe(false);
    expect(verdict.pilotRecommended).toBe(false);
    expect(verdict.pilotCny).toBe(61.9279);
    expect(verdict.reason).toContain('and fits false; full fits false; pilot recommended false');
  });

  it('checks a stored record against its fixture and source', () => {
    const record = buildWriteIndexRecord(fixtureOf(), SOURCE);
    expect(() => checkWriteIndexRecord(record, fixtureOf(), SOURCE)).not.toThrow();
    expect(() => checkWriteIndexRecord({ ...record, schema: 'other' }, fixtureOf(), SOURCE)).toThrow('schema mismatch');
    expect(() => checkWriteIndexRecord(record, fixtureOf(), { ...SOURCE, sha256: 'e'.repeat(64) })).toThrow(
      'source sha256 mismatch',
    );
    const drifted: WriteIndexRecord = { ...record, verdict: { ...record.verdict, pilotCny: 0 } };
    expect(() => checkWriteIndexRecord(drifted, fixtureOf(), SOURCE)).toThrow('record drifted from inputs');
  });

  it('prints eight reading lines: header, one per granularity, gates, verdict and cost', () => {
    const lines = writeIndexLines(buildWriteIndexRecord(fixtureOf(), SOURCE));
    expect(lines).toHaveLength(8);
    expect(lines[0]).toBe(`metric: ${LME_WRITE_INDEX_METRIC}`);
    expect(lines[1]).toBe('population: 500 tasks, 22 targeted coverage misses (R502), granularities turn/window/session');
    expect(lines[2]).toBe(
      'row turn: units 246750 (subset 10665), chars 256007309 (mean 1037.52), tokens 93611828 in + 63168000 out, CNY 373.9867 (input floor 101.101, CNY/task 0.748), subset CNY 16.2086 (CNY/task 0.7368), full fits false, pilot fits false',
    );
    expect(lines[5]).toBe('gates: arm ceiling CNY 6, pilot ceiling CNY 6, ceiling 4.4 pp');
    expect(lines[6]).toContain('verdict: cheapest session CNY 98.6544 (16.44x ceiling, CNY 22.42/pp), full fits false');
    expect(lines[6]).toContain('pilot session CNY 4.2775 fits true, pilot recommended true, dispatch false');
    expect(lines[7]).toBe('cost: CNY 0, 0 calls');
  });
});

describe('targeted coverage ids', () => {
  it('selects wrong answers whose treatment class the index could reach, sorted', () => {
    const residual = {
      rows: [
        { id: 'q2', treatment: { taskClass: 'numeric', correct: false } },
        { id: 'q1', treatment: { taskClass: 'truncated', correct: false } },
        { id: 'q3', treatment: { taskClass: 'full', correct: false } },
        { id: 'q4', treatment: { taskClass: 'unretGold', correct: true } },
        { id: 'q5', treatment: { taskClass: 'unretOther', correct: false } },
      ],
    };
    expect(targetedCoverageIds(residual)).toEqual(['q1', 'q2', 'q5']);
  });

  it('rejects a residual without rows, with a non-object row or with incomplete treatment fields', () => {
    expect(() => targetedCoverageIds(null)).toThrow('residual fixture has no rows array');
    expect(() => targetedCoverageIds({ rows: 'none' })).toThrow('residual fixture has no rows array');
    expect(() => targetedCoverageIds({ rows: ['q1'] })).toThrow('residual row must be an object');
    expect(() => targetedCoverageIds({ rows: [{ id: 'q1' }] })).toThrow(
      'residual row is missing id, treatment.correct or treatment.taskClass',
    );
    expect(() => targetedCoverageIds({ rows: [{ id: 7, treatment: { taskClass: 'full', correct: true } }] })).toThrow(
      'residual row is missing id, treatment.correct or treatment.taskClass',
    );
    expect(() => targetedCoverageIds({ rows: [{ id: 'q1', treatment: { taskClass: 'full', correct: 'no' } }] })).toThrow(
      'residual row is missing id, treatment.correct or treatment.taskClass',
    );
    expect(() => targetedCoverageIds({ rows: [{ id: 'q1', treatment: { taskClass: 1, correct: false } }] })).toThrow(
      'residual row is missing id, treatment.correct or treatment.taskClass',
    );
  });
});

function laneRow(
  id: string,
  questionType: string,
  question: string,
  sessions: readonly { readonly id: string; readonly text: string }[],
): Record<string, unknown> {
  return {
    question_id: id,
    question_type: questionType,
    question,
    question_date: '2023/05/28',
    answer: 'the answer',
    answer_session_ids: [sessions[0]!.id],
    haystack_session_ids: sessions.map((session) => session.id),
    haystack_dates: sessions.map(() => '2023/05/28 (Sun) 18:12'),
    haystack_sessions: sessions.map((session) => [{ role: 'user', content: session.text }]),
  };
}

const PROVENANCE = {
  releaseSha256: 'f'.repeat(64),
  residualPath: 'eval/fixtures/longmemeval-residual-ledger.json',
  residualSha256: 'e'.repeat(64),
};

describe('write-index fixture derivation', () => {
  it('counts units and characters for every granularity and scopes the subset to the targeted task', async () => {
    const full = [
      laneRow('q1', 'single-session-user', 'kitchen drawer keys', [
        { id: 's1', text: 'I left the kitchen keys in the drawer last Friday afternoon.' },
        { id: 's2', text: 'unrelated noise about the weather in the city.' },
      ]),
      laneRow('q2', 'single-session-user', 'green tea', [
        { id: 's3', text: 'I like green tea in the morning before work.' },
      ]),
    ];
    const residual = {
      rows: [
        { id: 'q1', treatment: { taskClass: 'truncated', correct: false } },
        { id: 'q2', treatment: { taskClass: 'full', correct: true } },
      ],
    };
    const fixture = await deriveWriteIndexFixture(full, residual, PROVENANCE);
    expect(fixture.schema).toBe(LME_WRITE_INDEX_FIXTURE_SCHEMA);
    expect(fixture.dataset).toEqual({
      name: 'LongMemEval-S (cleaned release, 500-task official split)',
      tasks: 2,
      releaseSha256: PROVENANCE.releaseSha256,
    });
    expect(fixture.provenance).toEqual(PROVENANCE);
    expect(fixture.subsetTasks).toBe(1);
    expect(fixture.rows.map((row) => row.granularity)).toEqual(['turn', 'window', 'session']);
    const tasks = longMemEvalTasks(full);
    const targeted = tasks.filter((task) => task.id === 'q1');
    for (const row of fixture.rows) {
      const all = tasks.flatMap((task) => laneChunkItems(task, row.granularity, true, WRITE_INDEX_WINDOW_CHARS));
      const subset = targeted.flatMap((task) => laneChunkItems(task, row.granularity, true, WRITE_INDEX_WINDOW_CHARS));
      expect(row.units).toBe(all.length);
      expect(row.chars).toBe(all.reduce((sum, item) => sum + item.statement.length, 0));
      expect(row.subsetUnits).toBe(subset.length);
      expect(row.subsetChars).toBe(subset.reduce((sum, item) => sum + item.statement.length, 0));
      expect(row.units).toBeGreaterThan(row.subsetUnits);
    }
    expect(validateWriteIndexFixture(fixture)).toEqual(fixture);
  });

  it('rejects a residual that names a task absent from the full fixture', async () => {
    const full = [laneRow('q1', 'single-session-user', 'x', [{ id: 's1', text: 'some text here' }])];
    const residual = { rows: [{ id: 'q9', treatment: { taskClass: 'truncated', correct: false } }] };
    await expect(deriveWriteIndexFixture(full, residual, PROVENANCE)).rejects.toThrow(
      'residual fixture names 1 tasks absent from the full fixture',
    );
  });

  it('rejects a residual with no coverage misses, which gives no targeted write unit', async () => {
    const full = [laneRow('q1', 'single-session-user', 'x', [{ id: 's1', text: 'some text here' }])];
    const residual = { rows: [{ id: 'q1', treatment: { taskClass: 'full', correct: true } }] };
    await expect(deriveWriteIndexFixture(full, residual, PROVENANCE)).rejects.toThrow(
      'no targeted task produced a turn write unit',
    );
  });
});
