import { describe, expect, it } from 'vitest';
import {
  LME_SELECTIVE_INDEX_FIXTURE_SCHEMA,
  LME_SELECTIVE_INDEX_KS,
  LME_SELECTIVE_INDEX_METRIC,
  LME_SELECTIVE_INDEX_SCHEMA,
  buildSelectiveIndexRecord,
  checkSelectiveIndexRecord,
  deriveSelectiveIndexFixture,
  selectiveIndexLines,
  validateSelectiveIndexFixture,
  type SelectiveIndexFixture,
  type SelectiveIndexRow,
} from '../longmemeval-selective-index.js';

const SOURCE = { path: 'eval/fixtures/longmemeval-selective-index-r514.json', sha256: 'a'.repeat(64) };

function baseRows(): SelectiveIndexRow[] {
  const rows: SelectiveIndexRow[] = [];
  for (let index = 0; index < 500; index += 1) {
    const miss = index < 22;
    rows.push({
      id: `task-${index}`,
      sessions: 20,
      selectedChars: [100, 200, 300, 400, 500],
      ansRank: index < 16 ? 1 : 6,
      tokRank: index % 2 === 0 ? 2 : null,
      missClass: miss ? 'truncated' : null,
      recovered: index < 8,
    });
  }
  return rows;
}

function baseFixture(): SelectiveIndexFixture {
  return {
    schema: LME_SELECTIVE_INDEX_FIXTURE_SCHEMA,
    dataset: { name: 'LongMemEval-S', tasks: 500, releaseSha256: 'b'.repeat(64) },
    provenance: {
      releaseSha256: 'b'.repeat(64),
      locusPath: 'eval/fixtures/longmemeval-fact-locus.json',
      locusSha256: 'c'.repeat(64),
      pilotPath: 'eval/results/poc-longmemeval-extract-pilot-r506.json',
      pilotSha256: 'd'.repeat(64),
    },
    anchor: {
      pilotRecord: 'eval/results/poc-longmemeval-extract-pilot-r506.json',
      extractionCalls: 1006,
      extractionCny: 3.6142,
      unitCny: 0.003593,
      meanPromptTokens: 2761,
      meanCompletionTokens: 141,
    },
    ingest: { sessions: 23854, overWindowSessions: 22933, overWindowChars: 244083004 },
    rows: baseRows(),
  };
}

function rawFixture(): Record<string, unknown> {
  return JSON.parse(JSON.stringify(baseFixture())) as Record<string, unknown>;
}

function rawRows(fixture: Record<string, unknown>): Record<string, unknown>[] {
  return fixture['rows'] as Record<string, unknown>[];
}

describe('validateSelectiveIndexFixture', () => {
  it('accepts a well-formed 500-task fixture', () => {
    const fixture = validateSelectiveIndexFixture(rawFixture());
    expect(fixture.rows).toHaveLength(500);
    expect(fixture.schema).toBe(LME_SELECTIVE_INDEX_FIXTURE_SCHEMA);
    expect(fixture.anchor.unitCny).toBe(0.003593);
    expect(fixture.ingest.overWindowSessions).toBe(22933);
  });

  it('rejects a wrong schema, a non-object fixture and a bad dataset or provenance', () => {
    expect(() => validateSelectiveIndexFixture(null)).toThrow('selective-index fixture must be an object');
    const badSchema = rawFixture();
    badSchema['schema'] = 'other/1';
    expect(() => validateSelectiveIndexFixture(badSchema)).toThrow('selective-index fixture schema must be');
    const badDataset = rawFixture();
    badDataset['dataset'] = null;
    expect(() => validateSelectiveIndexFixture(badDataset)).toThrow('dataset must be an object');
    const badName = rawFixture();
    (badName['dataset'] as Record<string, unknown>)['name'] = '';
    expect(() => validateSelectiveIndexFixture(badName)).toThrow('dataset.name must be a non-empty string');
    const badProvenance = rawFixture();
    (badProvenance['provenance'] as Record<string, unknown>)['locusSha256'] = 7;
    expect(() => validateSelectiveIndexFixture(badProvenance)).toThrow('provenance.locusSha256 must be a non-empty string');
  });

  it('rejects a bad anchor or ingest block', () => {
    const noAnchor = rawFixture();
    noAnchor['anchor'] = 'x';
    expect(() => validateSelectiveIndexFixture(noAnchor)).toThrow('anchor must be an object');
    const noIngest = rawFixture();
    noIngest['ingest'] = [];
    expect(() => validateSelectiveIndexFixture(noIngest)).toThrow('ingest must be an object');
    const badUnit = rawFixture();
    (badUnit['anchor'] as Record<string, unknown>)['unitCny'] = -1;
    expect(() => validateSelectiveIndexFixture(badUnit)).toThrow('anchor.unitCny must be a positive number');
    const badType = rawFixture();
    (badType['anchor'] as Record<string, unknown>)['unitCny'] = 'x';
    expect(() => validateSelectiveIndexFixture(badType)).toThrow('anchor.unitCny must be a positive number');
    const zeroUnit = rawFixture();
    (zeroUnit['anchor'] as Record<string, unknown>)['unitCny'] = 0;
    expect(() => validateSelectiveIndexFixture(zeroUnit)).toThrow('anchor.unitCny must be a positive number');
    const badCalls = rawFixture();
    (badCalls['anchor'] as Record<string, unknown>)['extractionCalls'] = 1.5;
    expect(() => validateSelectiveIndexFixture(badCalls)).toThrow('anchor.extractionCalls must be an integer >= 1');
    const badIngest = rawFixture();
    (badIngest['ingest'] as Record<string, unknown>)['overWindowSessions'] = -3;
    expect(() => validateSelectiveIndexFixture(badIngest)).toThrow('ingest.overWindowSessions must be an integer >= 0');
  });

  it('rejects a wrong row count, malformed rows and impossible ranks', () => {
    const shortRows = rawFixture();
    shortRows['rows'] = rawRows(shortRows).slice(1);
    expect(() => validateSelectiveIndexFixture(shortRows)).toThrow('rows must carry 500 tasks');
    const notArray = rawFixture();
    notArray['rows'] = {};
    expect(() => validateSelectiveIndexFixture(notArray)).toThrow('rows must be an array');
    const badRow = rawFixture();
    rawRows(badRow)[0] = 'row';
    expect(() => validateSelectiveIndexFixture(badRow)).toThrow('row 0 must be an object');
    const badChars = rawFixture();
    rawRows(badChars)[0]!['selectedChars'] = [1, 2, 3];
    expect(() => validateSelectiveIndexFixture(badChars)).toThrow('row 0 must carry 5 selectedChars entries');
    const badCharsType = rawFixture();
    rawRows(badCharsType)[0]!['selectedChars'] = [1, 2, 3, 4, 5];
    expect(validateSelectiveIndexFixture(badCharsType).rows[0]!.selectedChars).toEqual([1, 2, 3, 4, 5]);
    const decreasing = rawFixture();
    rawRows(decreasing)[0]!['selectedChars'] = [3, 2, 3, 4, 5];
    expect(() => validateSelectiveIndexFixture(decreasing)).toThrow('row 0 selectedChars must be non-decreasing');
    const badClass = rawFixture();
    rawRows(badClass)[0]!['missClass'] = 4;
    expect(() => validateSelectiveIndexFixture(badClass)).toThrow('row 0.missClass must be a string or null');
    const badRecovered = rawFixture();
    rawRows(badRecovered)[0]!['recovered'] = 'yes';
    expect(() => validateSelectiveIndexFixture(badRecovered)).toThrow('row 0.recovered must be a boolean');
    const badRank = rawFixture();
    rawRows(badRank)[0]!['ansRank'] = 0;
    expect(() => validateSelectiveIndexFixture(badRank)).toThrow('row 0.ansRank must be an integer >= 1');
    const blankId = rawFixture();
    rawRows(blankId)[0]!['id'] = '';
    expect(() => validateSelectiveIndexFixture(blankId)).toThrow('row 0.id must be a non-empty string');
    const badSessions = rawFixture();
    rawRows(badSessions)[0]!['sessions'] = 0;
    expect(() => validateSelectiveIndexFixture(badSessions)).toThrow('row 0.sessions must be an integer >= 1');
  });

  it('rejects a recovered row with no ranked evidence, and wrong miss or recovery counts', () => {
    const unranked = rawFixture();
    rawRows(unranked)[0]!['ansRank'] = null;
    rawRows(unranked)[0]!['tokRank'] = null;
    expect(() => validateSelectiveIndexFixture(unranked)).toThrow('row 0 is recovered but carries no ranked evidence session');
    const fewerMisses = rawFixture();
    rawRows(fewerMisses)[0]!['missClass'] = null;
    rawRows(fewerMisses)[0]!['recovered'] = false;
    rawRows(fewerMisses)[0]!['ansRank'] = 6;
    expect(() => validateSelectiveIndexFixture(fewerMisses)).toThrow('rows must carry 22 coverage misses');
    const fewerRecovered = rawFixture();
    rawRows(fewerRecovered)[0]!['recovered'] = false;
    expect(() => validateSelectiveIndexFixture(fewerRecovered)).toThrow('rows must carry 8 recoveries');
  });
});

describe('buildSelectiveIndexRecord', () => {
  it('prices every top-k row and reaches proceed when an affordable k covers the gate', () => {
    const fixture = validateSelectiveIndexFixture(rawFixture());
    const record = buildSelectiveIndexRecord(fixture, SOURCE);
    expect(record.schema).toBe(LME_SELECTIVE_INDEX_SCHEMA);
    expect(record.metric).toBe(LME_SELECTIVE_INDEX_METRIC);
    expect(record.topK).toHaveLength(LME_SELECTIVE_INDEX_KS.length);
    const first = record.topK[0]!;
    expect(first.k).toBe(1);
    expect(first.calls).toBe(500);
    expect(first.chars).toBe(50_000);
    expect(first.ansRecall).toBe(16);
    expect(first.ansRecallPp).toBeCloseTo(3.2, 5);
    expect(first.fitsCeiling).toBe(true);
    expect(first.meetsGate).toBe(true);
    expect(first.recoveredCovered).toBe(8);
    expect(record.verdict.bestAffordableK).toBe(1);
    expect(record.verdict.affordableMeetsGate).toBe(true);
    expect(record.verdict.outcome).toBe('proceed');
    expect(record.verdict.gateK).toBe(1);
    expect(record.verdict.dispatchRecommended).toBe(false);
    expect(record.cost).toEqual({ calls: 0, cny: 0 });
    expect(record.ingest.selector).toBe('over-window-sessions');
    expect(record.ingest.shareOfSessions).toBeCloseTo(0.9614, 4);
    expect(record.ingest.fitsCeiling).toBe(false);
  });

  it('retires when the best affordable k covers fewer than the gate and reads the gate k off the rows', () => {
    const fixture = baseFixture() as unknown as Record<string, unknown>;
    for (const row of rawRows(fixture).slice(0, 8)) {
      row['ansRank'] = 9;
      row['tokRank'] = null;
    }
    const validated = validateSelectiveIndexFixture(fixture);
    const record = buildSelectiveIndexRecord(validated, SOURCE);
    expect(record.verdict.bestAffordableK).toBe(1);
    expect(record.verdict.bestAffordableRecovered).toBe(0);
    expect(record.verdict.bestAffordablePp).toBe(0);
    expect(record.verdict.maxRecoveredInTable).toBe(0);
    expect(record.verdict.gateK).toBe(9);
    expect(record.verdict.gateKCalls).toBe(4500);
    expect(record.verdict.affordableMeetsGate).toBe(false);
    expect(record.verdict.outcome).toBe('retire');
    expect(record.verdict.reason).toContain('outset retire');
  });

  it('reports k=0 when no k fits the arm ceiling', () => {
    const fixture = rawFixture();
    for (const row of rawRows(fixture)) row['selectedChars'] = [50_000_000, 60_000_000, 70_000_000, 80_000_000, 90_000_000];
    const validated = validateSelectiveIndexFixture(fixture);
    const record = buildSelectiveIndexRecord(validated, SOURCE);
    expect(record.topK.every((row) => !row.fitsCeiling)).toBe(true);
    expect(record.verdict.bestAffordableK).toBe(0);
    expect(record.verdict.bestAffordableRecovered).toBe(0);
    expect(record.verdict.bestAffordablePp).toBe(0);
    expect(record.verdict.outcome).toBe('retire');
  });

  it('counts a token-only coverage at the same k', () => {
    const fixture = rawFixture();
    rawRows(fixture)[0]!['ansRank'] = null;
    rawRows(fixture)[0]!['tokRank'] = 3;
    const validated = validateSelectiveIndexFixture(fixture);
    const record = buildSelectiveIndexRecord(validated, SOURCE);
    expect(record.topK[0]!.tokRecall).toBe(0);
    expect(record.topK[2]!.tokRecall).toBe(250);
    expect(record.topK[0]!.recoveredCovered).toBe(7);
    expect(record.topK[1]!.recoveredCovered).toBe(7);
    expect(record.topK[2]!.recoveredCovered).toBe(8);
    expect(record.topK[1]!.meetsGate).toBe(false);
    expect(record.topK[2]!.meetsGate).toBe(true);
  });
});

describe('checkSelectiveIndexRecord and selectiveIndexLines', () => {
  it('accepts the rebuilt record and refuses schema, source and drift changes', () => {
    const fixture = validateSelectiveIndexFixture(rawFixture());
    const record = buildSelectiveIndexRecord(fixture, SOURCE);
    expect(() => checkSelectiveIndexRecord(record, fixture, SOURCE)).not.toThrow();
    expect(() => checkSelectiveIndexRecord({ ...record, schema: 'other/1' }, fixture, SOURCE)).toThrow('schema mismatch');
    expect(() => checkSelectiveIndexRecord(record, fixture, { ...SOURCE, sha256: 'e'.repeat(64) })).toThrow(
      'source sha256 mismatch',
    );
    const drifted = { ...record, verdict: { ...record.verdict, bestAffordableK: 5 } };
    expect(() => checkSelectiveIndexRecord(drifted, fixture, SOURCE)).toThrow('record drifted from inputs');
  });

  it('prints the metric, every top-k row, the ingest row, the verdict and the cost', () => {
    const fixture = validateSelectiveIndexFixture(rawFixture());
    const lines = selectiveIndexLines(buildSelectiveIndexRecord(fixture, SOURCE));
    expect(lines[0]).toBe(`metric: ${LME_SELECTIVE_INDEX_METRIC}`);
    expect(lines[1]).toContain('population: 500 tasks, 22 misses, 8 recoveries');
    expect(lines.filter((line) => line.startsWith('top-'))).toHaveLength(5);
    expect(lines.join('\n')).toContain('ingest over-window-sessions: calls 22933');
    expect(lines.join('\n')).toContain('verdict: outcome proceed');
    expect(lines.at(-1)).toBe('cost: CNY 0, 0 calls');
  });
});

describe('deriveSelectiveIndexFixture', () => {
  const long = 'word '.repeat(400);
  const fullFixture = [
    {
      question_id: 'q1',
      question_type: 'single-session-user',
      question: 'Which model kit did I buy?',
      answer: 'B-29',
      question_date: '2023-06-01',
      haystack_sessions: [
        [
          { role: 'user', content: 'I bought a model kit' },
          { role: 'assistant', content: 'Nice' },
        ],
        [{ role: 'user', content: long }],
        [{ role: 'user', content: 'unrelated chatter' }],
      ],
      haystack_dates: ['2023-05-01', '2023-05-02', '2023-05-03'],
      haystack_session_ids: ['s1', 's2', 's3'],
      answer_session_ids: ['s1'],
    },
    {
      question_id: 'q2',
      question_type: 'single-session-user',
      question: 'What did I say about the weather?',
      answer: 'sunny',
      question_date: '2023-06-01',
      haystack_sessions: [[{ role: 'user', content: 'the weather is sunny' }]],
      haystack_dates: ['2023-05-01'],
      haystack_session_ids: ['s9'],
      answer_session_ids: ['s9'],
    },
  ];
  const locus = {
    tasks: [
      { id: 'q1', answerSessions: ['s1'], tokens: [{ sessions: ['s2'] }] },
      { id: 'q2', answerSessions: ['s9'], tokens: [] },
    ],
  };
  const pilot = {
    items: [
      {
        id: 'q1',
        coverageClass: 'truncated',
        correct: true,
        extraction: [
          { usage: { promptTokens: 1000, completionTokens: 100 } },
          { usage: { promptTokens: 3000, completionTokens: 200 } },
        ],
      },
    ],
  };
  const provenance = {
    releaseSha256: 'b'.repeat(64),
    locusPath: 'eval/fixtures/longmemeval-fact-locus.json',
    locusSha256: 'c'.repeat(64),
    pilotPath: 'eval/results/poc-longmemeval-extract-pilot-r506.json',
    pilotSha256: 'd'.repeat(64),
  };

  it('ranks sessions lexically, marks the pilot task and aggregates the anchor and ingest blocks', () => {
    const fixture = deriveSelectiveIndexFixture(fullFixture, locus, pilot, provenance);
    const q1 = fixture.rows.find((row) => row.id === 'q1')!;
    expect(q1.sessions).toBe(3);
    expect(q1.ansRank).toBe(1);
    expect(q1.tokRank).toBe(2);
    expect(q1.missClass).toBe('truncated');
    expect(q1.recovered).toBe(true);
    expect(q1.selectedChars[0]).toBeLessThan(q1.selectedChars[4]!);
    const q2 = fixture.rows.find((row) => row.id === 'q2')!;
    expect(q2.missClass).toBeNull();
    expect(q2.recovered).toBe(false);
    expect(q2.tokRank).toBeNull();
    expect(fixture.anchor.extractionCalls).toBe(2);
    expect(fixture.anchor.meanPromptTokens).toBe(2000);
    expect(fixture.anchor.meanCompletionTokens).toBe(150);
    expect(fixture.anchor.extractionCny).toBeGreaterThan(0);
    expect(fixture.anchor.unitCny).toBeGreaterThan(0);
    expect(fixture.ingest.sessions).toBe(4);
    expect(fixture.ingest.overWindowSessions).toBe(1);
    expect(fixture.ingest.overWindowChars).toBe(long.length);
    expect(fixture.rows).toHaveLength(2);
  });

  it('refuses a locus row missing for a task and malformed locus or pilot documents', () => {
    expect(() =>
      deriveSelectiveIndexFixture(fullFixture, { tasks: [{ id: 'q1', answerSessions: ['s1'], tokens: [] }] }, pilot, provenance),
    ).toThrow('locus fixture has no row for task q2');
    expect(() => deriveSelectiveIndexFixture(fullFixture, { tasks: 'x' }, pilot, provenance)).toThrow(
      'locus fixture tasks must be an array',
    );
    expect(() => deriveSelectiveIndexFixture(fullFixture, { tasks: [null] }, pilot, provenance)).toThrow(
      'locus task 0 must be an object',
    );
    expect(() =>
      deriveSelectiveIndexFixture(fullFixture, { tasks: [{ id: 'q1', answerSessions: [], tokens: 'x' }] }, pilot, provenance),
    ).toThrow('locus task 0.tokens must be an array');
    expect(() =>
      deriveSelectiveIndexFixture(
        fullFixture,
        { tasks: [{ id: 'q1', answerSessions: ['s1'], tokens: [{}] }] },
        pilot,
        provenance,
      ),
    ).toThrow('locus token 0.sessions must be an array');
    expect(() => deriveSelectiveIndexFixture(fullFixture, locus, { items: 'x' }, provenance)).toThrow(
      'pilot record items must be an array',
    );
    expect(() => deriveSelectiveIndexFixture(fullFixture, locus, { items: [{ id: 'q1' }] }, provenance)).toThrow(
      'pilot item 0.extraction must be an array',
    );
    expect(() =>
      deriveSelectiveIndexFixture(
        fullFixture,
        locus,
        { items: [{ id: 'q1', extraction: [], correct: 'yes' }] },
        provenance,
      ),
    ).toThrow('pilot item 0.correct must be a boolean');
    expect(() =>
      deriveSelectiveIndexFixture(
        fullFixture,
        locus,
        { items: [{ id: 'q1', coverageClass: 'truncated', extraction: [null], correct: true }] },
        provenance,
      ),
    ).toThrow('pilot item 0 call 0 must be an object');
    expect(() =>
      deriveSelectiveIndexFixture(
        fullFixture,
        locus,
        { items: [{ id: 'q1', coverageClass: 'truncated', extraction: [{ usage: { promptTokens: 'x', completionTokens: 1 } }], correct: true }] },
        provenance,
      ),
    ).toThrow('pilot item 0 promptTokens must be an integer >= 0');
    expect(() =>
      deriveSelectiveIndexFixture(
        fullFixture,
        locus,
        { items: [{ id: 'q1', coverageClass: 'truncated', extraction: [{ usage: 'x' }], correct: true }] },
        provenance,
      ),
    ).toThrow('pilot item 0 usage must be an object');
  });
});
