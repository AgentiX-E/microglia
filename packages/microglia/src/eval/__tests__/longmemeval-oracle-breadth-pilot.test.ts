import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  LME_ORACLE_BREADTH_CALLS,
  LME_ORACLE_BREADTH_CNY,
  LME_ORACLE_BREADTH_FIXTURE_REL,
  LME_ORACLE_BREADTH_GATE,
  LME_ORACLE_BREADTH_GOLD_SESSIONS,
  LME_ORACLE_BREADTH_K,
  LME_ORACLE_BREADTH_MULTI_SESSION,
  LME_ORACLE_BREADTH_PARTIAL,
  LME_ORACLE_BREADTH_RECORD,
  LME_ORACLE_BREADTH_SCHEMA,
  LME_ORACLE_BREADTH_TASKS,
  LME_ORACLE_BREADTH_TASK_PP,
  breadthCoverageOf,
  breadthOutcomeOf,
  checkOracleBreadthFixture,
  deriveOracleBreadthFixture,
  oracleBreadthLines,
  type OracleBreadthFixture,
} from '../longmemeval-oracle-breadth-pilot.js';
import type { ExtractCoverageClass, ExtractPilotRecord } from '../longmemeval-extract-pilot.js';
import type { SelectiveProbeFixture } from '../longmemeval-selective-probe.js';

/** The 22 targets' gold session counts, the histogram the registered fixture carries. */
const GOLD_COUNTS = [1, 2, 2, 2, 2, 2, 2, 2, 2, 2, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5, 5, 5];

const PROVENANCE = {
  releaseSha256: 'a'.repeat(64),
  probeFixtureSha256: 'b'.repeat(64),
};

function taskId(index: number): string {
  return `t${String(index).padStart(2, '0')}`;
}

function releasedRow(index: number, goldCount: number): Record<string, unknown> {
  const id = taskId(index);
  const gold = Array.from({ length: goldCount }, (_, g) => `answer_${id}_${g}`);
  const noise = [`noise_${id}_a`, `noise_${id}_b`];
  const ids = [noise[0]!, ...gold, noise[1]!];
  const sessions = ids.map((sessionId) => [
    {
      role: 'user',
      content: sessionId.startsWith('answer_')
        ? `The user mentioned the ${id} detail in this session.`
        : `The user said hello on an ordinary afternoon.`,
    },
  ]);
  return {
    question_id: id,
    question_type: 'multi-session',
    question: `What did the user mention about ${id}?`,
    question_date: '2023/06/01 (Thu) 10:00',
    answer: 'a detail',
    answer_session_ids: gold,
    haystack_dates: ids.map((_, position) => `2023/05/${String(position + 1).padStart(2, '0')}`),
    haystack_session_ids: ids,
    haystack_sessions: sessions,
  };
}

function fullFixture(): Record<string, unknown>[] {
  return GOLD_COUNTS.map((goldCount, index) => releasedRow(index, goldCount));
}

function probeFixture(ids: readonly string[]): SelectiveProbeFixture {
  const classes: Record<string, ExtractCoverageClass> = {};
  for (const id of ids) classes[id] = 'numeric';
  return {
    schema: 'microglia.longmemeval-selective-probe-fixture/1',
    dataset: { name: 'synthetic probe', tasks: ids.length, releaseSha256: PROVENANCE.releaseSha256 },
    provenance: {
      releaseSha256: PROVENANCE.releaseSha256,
      selectiveIndexSha256: 'c'.repeat(64),
      extractPilotSha256: 'd'.repeat(64),
      residualLedgerSha256: 'e'.repeat(64),
    },
    targets: {
      schema: 'microglia.longmemeval-extract-pilot-targets/1',
      source: { ledger: 'eval/fixtures/longmemeval-residual-ledger.json', ledgerSha256: 'f'.repeat(64), record: 'poc-longmemeval-residual-ledger-r502' },
      ids,
      classes,
    },
    selected: [],
    tasks: [],
  };
}

function probe22(): SelectiveProbeFixture {
  return probeFixture(GOLD_COUNTS.map((_, index) => taskId(index)));
}

function validFixture(): OracleBreadthFixture {
  return deriveOracleBreadthFixture(fullFixture(), probe22(), PROVENANCE);
}

function mutated(edit: (fixture: Record<string, unknown>) => void): unknown {
  const clone = JSON.parse(JSON.stringify(validFixture())) as Record<string, unknown>;
  edit(clone);
  return clone;
}

function asRecord(value: unknown): Record<string, unknown> {
  return value as Record<string, unknown>;
}

function itemsRecord(rows: readonly unknown[], extra: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    schema: 'microglia.longmemeval-extract-pilot/1',
    metric: 'longmemeval-extract-pilot@write-side-fact-index@session-pilot/1',
    lane: 'longmemeval-s',
    arm: 'cortex-notes-extract-session-stem-time-budget48k-pilot',
    baseline: { arm: 'cortex-notes-window-stem-time-budget48k', correct: 0, total: 22 },
    model: 'deepseek-flash',
    ceiling: { calls: LME_ORACLE_BREADTH_CALLS, cny: LME_ORACLE_BREADTH_CNY, cnyPerUsd: 7.2 },
    generation: {
      extractionMaxTokens: 320,
      answerMaxTokens: 4096,
      judgeMaxTokens: 512,
      extractionThinking: 'off',
      judgeThinking: 'off',
    },
    targets: { sha256: 'a'.repeat(64), ids: 22, ledgerSha256: 'b'.repeat(64) },
    fixture: { sha256: 'c'.repeat(64), tasks: 22 },
    planned: 22,
    dispatched: 22,
    stop: 'completed',
    items: rows,
    totals: {
      tasks: 22,
      sessions: 69,
      extractionCalls: 69,
      emptyExtractions: 0,
      notes: 0,
      packChars: 0,
      calls: 113,
      promptTokens: 0,
      cachedTokens: 0,
      completionTokens: 0,
      usd: 0,
      cny: 0.1234,
      parsed: 22,
      parseFailures: 0,
      judged: 22,
      recovered: 0,
      recoveredByClass: { truncated: 0, unretGold: 0, unretOther: 0, numeric: 0 },
    },
    verdicts: {
      ceilingRespected: true,
      planComplete: true,
      judgeComplete: true,
      promptsHashed: true,
      targetsMatched: true,
      parseGuard: true,
    },
    verdict: { outcome: 'retire', recovered: 0, gate: 8, projectedDeltaPp: 0 },
    limitations: [],
    ...extra,
  };
}

function recordOf(options: {
  readonly recovered?: number;
  readonly stop?: string;
  readonly tasks?: number;
  readonly judged?: number;
  readonly ceilingRespected?: boolean;
  readonly items?: readonly unknown[];
}): ExtractPilotRecord {
  const base = itemsRecord(options.items ?? []);
  const totals = {
    ...(base['totals'] as Record<string, unknown>),
    recovered: options.recovered ?? 0,
    tasks: options.tasks ?? 22,
    judged: options.judged ?? 22,
  };
  const verdicts = {
    ...(base['verdicts'] as Record<string, unknown>),
    ceilingRespected: options.ceilingRespected ?? true,
  };
  return {
    ...base,
    stop: options.stop ?? 'completed',
    totals,
    verdicts,
  } as unknown as ExtractPilotRecord;
}

function coverageItem(
  id: string,
  notes: string,
  rendered: string,
  packIds: readonly string[],
): Record<string, unknown> {
  return {
    id,
    coverageClass: 'numeric',
    sessions: 1,
    extraction: [{ promptSha256: 'a'.repeat(64), reply: notes, usage: { promptTokens: 1, cachedTokens: 0, completionTokens: 1 }, band: 'off_peak', calls: 1 }],
    notes: 1,
    pack: { rendered, ids: packIds },
    answer: { promptSha256: 'a'.repeat(64), reply: 'answer', usage: { promptTokens: 1, cachedTokens: 0, completionTokens: 1 }, band: 'off_peak', calls: 1 },
    parsed: true,
    judgeVerdict: 'no',
    correct: false,
    usd: 0,
    cny: 0,
  };
}

describe('R523 oracle-breadth constants', () => {
  it('commits the registered schema, fixture path, record name and thresholds', () => {
    expect(LME_ORACLE_BREADTH_SCHEMA).toBe('microglia.longmemeval-oracle-breadth-fixture/1');
    expect(LME_ORACLE_BREADTH_FIXTURE_REL).toBe('eval/fixtures/longmemeval-oracle-breadth-r523.json');
    expect(LME_ORACLE_BREADTH_RECORD).toBe('poc-longmemeval-oracle-breadth-r523');
    expect(LME_ORACLE_BREADTH_TASKS).toBe(22);
    expect(LME_ORACLE_BREADTH_GOLD_SESSIONS).toBe(69);
    expect(LME_ORACLE_BREADTH_MULTI_SESSION).toBe(21);
    expect(LME_ORACLE_BREADTH_CALLS).toBe(140);
    expect(LME_ORACLE_BREADTH_CNY).toBe(0.6);
    expect(LME_ORACLE_BREADTH_GATE).toBe(8);
    expect(LME_ORACLE_BREADTH_PARTIAL).toBe(4);
    expect(LME_ORACLE_BREADTH_TASK_PP).toBe(0.2);
    expect([...LME_ORACLE_BREADTH_K]).toEqual([1, 2, 3, 4, 5]);
  });
});

describe('deriveOracleBreadthFixture', () => {
  it('restricts every target to its gold sessions and records the gold histogram', () => {
    const fixture = validFixture();
    expect(fixture.schema).toBe(LME_ORACLE_BREADTH_SCHEMA);
    expect(fixture.dataset.tasks).toBe(22);
    expect(fixture.dataset.releaseSha256).toBe(PROVENANCE.releaseSha256);
    expect(fixture.provenance).toEqual(PROVENANCE);
    expect(fixture.breadth.targets).toBe(22);
    expect(fixture.breadth.goldSessions).toBe(69);
    expect(fixture.breadth.multiSession).toBe(21);
    expect(fixture.selected).toHaveLength(22);
    expect(fixture.tasks).toHaveLength(22);
    expect(fixture.targets.ids).toHaveLength(22);
    const first = fixture.selected[0]!;
    expect(first.id).toBe('t00');
    expect(first.goldSessions).toBe(1);
    expect(first.sessionIds).toEqual(['answer_t00_0']);
    expect(first.goldRanks).toEqual([1]);
    expect(first.chars).toBeGreaterThan(0);
    const row = asRecord(fixture.tasks[0]!);
    expect(row['haystack_session_ids']).toEqual(['answer_t00_0']);
    expect((row['haystack_sessions'] as readonly unknown[]).length).toBe(1);
    expect((row['haystack_dates'] as readonly unknown[]).length).toBe(1);
  });

  it('ranks every gold session over the full haystack, not over the trimmed one', () => {
    const fixture = deriveOracleBreadthFixture(
      [
        {
          question_id: 'q1',
          question_type: 'multi-session',
          question: 'What did the user mention about tomato?',
          question_date: '2023/06/01 (Thu) 10:00',
          answer: 'a detail',
          answer_session_ids: ['gold_a', 'gold_b'],
          haystack_dates: ['2023/05/01', '2023/05/02', '2023/05/03'],
          haystack_session_ids: ['noise_top', 'gold_b', 'gold_a'],
          haystack_sessions: [
            [{ role: 'user', content: 'The user mentioned tomato and basil.' }],
            [{ role: 'user', content: 'The user mentioned tomato only.' }],
            [{ role: 'user', content: 'The user mentioned something else entirely.' }],
          ],
        },
      ],
      probeFixture(['q1']),
      PROVENANCE,
    );
    const row = fixture.selected[0]!;
    expect(row.sessionIds).toEqual(['gold_a', 'gold_b']);
    expect(row.goldRanks).toEqual([3, 2]);
    expect(fixture.breadth.goldAtK).toEqual({ '1': 0, '2': 1, '3': 2, '4': 2, '5': 2 });
    expect(asRecord(fixture.tasks[0]!)['haystack_session_ids']).toEqual(['gold_a', 'gold_b']);
  });

  it('refuses a released fixture that is not an array of rows', () => {
    expect(() => deriveOracleBreadthFixture({}, probe22(), PROVENANCE)).toThrow(
      'released fixture must be an array of rows',
    );
  });

  it('refuses a target the released fixture has no row for', () => {
    const rows = fullFixture().filter((row) => row['question_id'] !== 't03');
    expect(() => deriveOracleBreadthFixture(rows, probe22(), PROVENANCE)).toThrow(
      'released fixture has no row for target t03',
    );
  });

  it('refuses a row whose answer_session_ids is missing, empty or not strings', () => {
    const rows = fullFixture();
    delete rows[0]!['answer_session_ids'];
    expect(() => deriveOracleBreadthFixture(rows, probe22(), PROVENANCE)).toThrow(
      'target t00: answer_session_ids must be a non-empty array',
    );
    const empty = fullFixture();
    empty[0]!['answer_session_ids'] = [];
    expect(() => deriveOracleBreadthFixture(empty, probe22(), PROVENANCE)).toThrow(
      'target t00: answer_session_ids must be a non-empty array',
    );
    const nonString = fullFixture();
    nonString[0]!['answer_session_ids'] = ['answer_t00_0', 7];
    expect(() => deriveOracleBreadthFixture(nonString, probe22(), PROVENANCE)).toThrow(
      'longmemeval t00.answer_session_ids[1]: expected non-empty string',
    );
  });

  it('refuses a gold session that is not in the haystack', () => {
    const rows = fullFixture();
    rows[0]!['answer_session_ids'] = ['ghost_session'];
    expect(() => deriveOracleBreadthFixture(rows, probe22(), PROVENANCE)).toThrow(
      'target t00: gold session ghost_session is not in the haystack',
    );
  });

  it('refuses a trimmed row whose statements do not match its gold session count', () => {
    const rows = fullFixture();
    // A gold id named twice resolves to one statement, so two gold entries cannot be two sessions.
    rows[0]!['answer_session_ids'] = ['answer_t00_0', 'answer_t00_0'];
    expect(() => deriveOracleBreadthFixture(rows, probe22(), PROVENANCE)).toThrow(
      'target t00: trimmed task yields 1 statements for 2 gold sessions',
    );
  });
});

describe('checkOracleBreadthFixture', () => {
  it('accepts the committed 22-target fixture and its registered breadth', () => {
    const fixture = checkOracleBreadthFixture(
      JSON.parse(readFileSync(LME_ORACLE_BREADTH_FIXTURE_REL, 'utf8')) as unknown,
    );
    expect(fixture.breadth.goldSessions).toBe(69);
    expect(fixture.breadth.multiSession).toBe(21);
    expect(fixture.breadth.goldAtK['1']).toBe(10);
    expect(fixture.breadth.goldAtK['2']).toBe(19);
    expect(fixture.breadth.goldAtK['3']).toBe(22);
    expect(fixture.breadth.goldAtK['4']).toBe(28);
    expect(fixture.breadth.goldAtK['5']).toBe(30);
    expect(fixture.selected).toHaveLength(22);
  });

  it('rejects the wrong shape, schema, dataset and provenance', () => {
    expect(() => checkOracleBreadthFixture([])).toThrow('oracle-breadth fixture must be an object');
    expect(() => checkOracleBreadthFixture(mutated((f) => (f['schema'] = 'bad/1')))).toThrow(
      `oracle-breadth fixture schema must be ${LME_ORACLE_BREADTH_SCHEMA}`,
    );
    expect(() => checkOracleBreadthFixture(mutated((f) => (f['dataset'] = 'x')))).toThrow(
      'oracle-breadth dataset must be an object',
    );
    expect(() => checkOracleBreadthFixture(mutated((f) => (asRecord(f['dataset'])['name'] = ' ')))).toThrow(
      'dataset.name must be a non-empty string',
    );
    expect(() => checkOracleBreadthFixture(mutated((f) => (asRecord(f['dataset'])['tasks'] = 21)))).toThrow(
      'dataset.tasks must be 22',
    );
    expect(() => checkOracleBreadthFixture(mutated((f) => (f['provenance'] = [])))).toThrow(
      'oracle-breadth provenance must be an object',
    );
    expect(() => checkOracleBreadthFixture(mutated((f) => (asRecord(f['provenance'])['releaseSha256'] = '')))).toThrow(
      'provenance.releaseSha256 must be a non-empty string',
    );
    expect(() => checkOracleBreadthFixture(mutated((f) => (asRecord(f['provenance'])['probeFixtureSha256'] = 7)))).toThrow(
      'provenance.probeFixtureSha256 must be a non-empty string',
    );
  });

  it('rejects malformed targets and breadth blocks', () => {
    expect(() => checkOracleBreadthFixture(mutated((f) => (f['targets'] = [])))).toThrow(
      'oracle-breadth targets must be an object',
    );
    expect(() => checkOracleBreadthFixture(mutated((f) => (asRecord(f['targets'])['schema'] = 'bad/1')))).toThrow(
      'oracle-breadth targets.schema must be microglia.longmemeval-extract-pilot-targets/1',
    );
    expect(() => checkOracleBreadthFixture(mutated((f) => (asRecord(f['targets'])['source'] = null)))).toThrow(
      'oracle-breadth targets.source must be an object',
    );
    expect(() =>
      checkOracleBreadthFixture(mutated((f) => (asRecord(asRecord(f['targets'])['source'])['ledger'] = ''))),
    ).toThrow('targets.source.ledger must be a non-empty string');
    expect(() =>
      checkOracleBreadthFixture(mutated((f) => (asRecord(f['targets'])['ids'] = ['t00']))),
    ).toThrow('oracle-breadth targets.ids must carry 22 ids');
    expect(() =>
      checkOracleBreadthFixture(mutated((f) => (asRecord(f['targets'])['classes'] = {}))),
    ).toThrow('oracle-breadth targets.classes must name every target');
    expect(() => checkOracleBreadthFixture(mutated((f) => (f['breadth'] = 'x')))).toThrow(
      'oracle-breadth breadth must be an object',
    );
    expect(() => checkOracleBreadthFixture(mutated((f) => (asRecord(f['breadth'])['targets'] = 21)))).toThrow(
      'breadth.targets must be 22',
    );
    expect(() => checkOracleBreadthFixture(mutated((f) => (asRecord(f['breadth'])['goldSessions'] = 68)))).toThrow(
      'breadth.goldSessions must be 69',
    );
    expect(() => checkOracleBreadthFixture(mutated((f) => (asRecord(f['breadth'])['multiSession'] = 20)))).toThrow(
      'breadth.multiSession must be 21',
    );
    expect(() => checkOracleBreadthFixture(mutated((f) => (asRecord(f['breadth'])['goldAtK'] = [])))).toThrow(
      'breadth.goldAtK must be an object',
    );
    expect(() =>
      checkOracleBreadthFixture(mutated((f) => (asRecord(asRecord(f['breadth'])['goldAtK'])['1'] = -1))),
    ).toThrow('breadth.goldAtK.1 must be a non-negative integer');
    expect(() =>
      checkOracleBreadthFixture(
        mutated((f) => {
          const atK = asRecord(asRecord(f['breadth'])['goldAtK']);
          atK['1'] = 5;
          atK['2'] = 4;
        }),
      ),
    ).toThrow('breadth.goldAtK.2 must be monotone and at most 69');
    expect(() =>
      checkOracleBreadthFixture(mutated((f) => (asRecord(asRecord(f['breadth'])['goldAtK'])['5'] = 70))),
    ).toThrow('breadth.goldAtK.5 must be monotone and at most 69');
  });

  it('rejects malformed selected rows', () => {
    expect(() => checkOracleBreadthFixture(mutated((f) => (f['selected'] = [])))).toThrow(
      'oracle-breadth selected must carry 22 rows',
    );
    expect(() => checkOracleBreadthFixture(mutated((f) => ((f['selected'] as unknown[])[0] = 'x')))).toThrow(
      'selected[0] must be an object',
    );
    expect(() =>
      checkOracleBreadthFixture(mutated((f) => (asRecord((f['selected'] as unknown[])[0])['id'] = 't01'))),
    ).toThrow('selected repeats task t01');
    expect(() =>
      checkOracleBreadthFixture(mutated((f) => (asRecord((f['selected'] as unknown[])[0])['id'] = ''))),
    ).toThrow('selected[0].id must be a non-empty string');
    expect(() =>
      checkOracleBreadthFixture(mutated((f) => (asRecord((f['selected'] as unknown[])[0])['sessionIds'] = []))),
    ).toThrow('selected[0].sessionIds must be a non-empty array');
    expect(() =>
      checkOracleBreadthFixture(
        mutated((f) => (asRecord((f['selected'] as unknown[])[0])['sessionIds'] = [''])),
      ),
    ).toThrow('selected[0].sessionIds[] must be a non-empty string');
    expect(() =>
      checkOracleBreadthFixture(mutated((f) => (asRecord((f['selected'] as unknown[])[0])['goldSessions'] = 2))),
    ).toThrow('selected[0].goldSessions must equal the session id count');
    expect(() =>
      checkOracleBreadthFixture(mutated((f) => (asRecord((f['selected'] as unknown[])[0])['chars'] = -1))),
    ).toThrow('selected[0].chars must be a non-negative integer');
    expect(() =>
      checkOracleBreadthFixture(mutated((f) => (asRecord((f['selected'] as unknown[])[0])['goldRanks'] = []))),
    ).toThrow('selected[0].goldRanks must match the session id count');
    expect(() =>
      checkOracleBreadthFixture(
        mutated((f) => (asRecord((f['selected'] as unknown[])[0])['goldRanks'] = [0])),
      ),
    ).toThrow('selected[0].goldRanks must be 1-based');
    expect(() =>
      checkOracleBreadthFixture(
        mutated((f) => {
          const row = asRecord((f['selected'] as unknown[])[0]);
          row['sessionIds'] = ['a', 'b'];
          row['goldSessions'] = 2;
          row['goldRanks'] = [1, 2];
        }),
      ),
    ).toThrow('oracle-breadth rows must sum to the registered gold session count');
  });

  it('rejects malformed tasks and a task whose statements disagree with its row', () => {
    expect(() => checkOracleBreadthFixture(mutated((f) => (f['tasks'] = [])))).toThrow(
      'oracle-breadth tasks must carry 22 rows',
    );
    expect(() =>
      checkOracleBreadthFixture(mutated((f) => (asRecord((f['tasks'] as unknown[])[0])['question_id'] = 'zzz'))),
    ).toThrow('trimmed task zzz is not in selected');
    expect(() =>
      checkOracleBreadthFixture(
        mutated((f) => {
          const task = asRecord((f['tasks'] as unknown[])[0]);
          task['haystack_sessions'] = [];
          task['haystack_dates'] = [];
          task['haystack_session_ids'] = [];
        }),
      ),
    ).toThrow('trimmed task t00 must carry 1 statements');
  });
});

describe('breadthOutcomeOf', () => {
  const fixture = validFixture();

  it('confirms breadth at the gate and projects 0.2 pp per recovery', () => {
    const verdict = breadthOutcomeOf(recordOf({ recovered: 8 }), fixture);
    expect(verdict.outcome).toBe('breadth-confirmed');
    expect(verdict.gate).toBe(8);
    expect(verdict.projectedDeltaPp).toBe(1.6);
    expect(verdict.reason).toContain('R524 prices the deployable top-k selection lever');
    expect(verdict.reason).toContain('top-1 of 69 gold sessions under R514: 22');
  });

  it('calls the middle band partial and the low band contract-bound', () => {
    expect(breadthOutcomeOf(recordOf({ recovered: 4 }), fixture).outcome).toBe('partial');
    expect(breadthOutcomeOf(recordOf({ recovered: 7 }), fixture).reason).toContain(
      'R524 tests the citation-lock contract at oracle breadth',
    );
    const bound = breadthOutcomeOf(recordOf({ recovered: 3 }), fixture);
    expect(bound.outcome).toBe('contract-bound');
    expect(bound.projectedDeltaPp).toBe(0.6);
    expect(bound.reason).toContain('R524 tests the citation-lock write contract at oracle breadth');
  });

  it('refuses a reading from an incomplete or over-ceiling record', () => {
    for (const record of [
      recordOf({ recovered: 9, stop: 'call-ceiling' }),
      recordOf({ recovered: 9, tasks: 21 }),
      recordOf({ recovered: 9, judged: 21 }),
      recordOf({ recovered: 9, ceilingRespected: false }),
    ]) {
      const verdict = breadthOutcomeOf(record, fixture);
      expect(verdict.outcome).toBe('incomplete');
      expect(verdict.reason).toContain('nothing is authorised until a complete record exists');
    }
  });
});

describe('breadthCoverageOf', () => {
  const fixture = validFixture();

  it('counts answer tokens in notes and pack and the empty packs', () => {
    const record = recordOf({
      items: [
        coverageItem('t00', '2023-05-01: the user bought a detail.', '2023-05-01: detail', ['t00#x0000.0000']),
        coverageItem('t01', '2023-05-01: the user bought a ladder.', '2023-05-01: ladder', ['t01#x0000.0000']),
      ],
    });
    const coverage = breadthCoverageOf(record, fixture);
    expect(coverage.tasks).toBe(2);
    expect(coverage.answerInNotes).toBe(1);
    expect(coverage.answerInPack).toBe(1);
    expect(coverage.emptyPacks).toBe(0);
  });

  it('returns zero coverage for a pack that carries nothing and counts empty packs', () => {
    const record = recordOf({
      items: [coverageItem('t00', 'NONE', '', [])],
    });
    const coverage = breadthCoverageOf(record, fixture);
    expect(coverage.answerInNotes).toBe(0);
    expect(coverage.answerInPack).toBe(0);
    expect(coverage.emptyPacks).toBe(1);
  });
});

describe('oracleBreadthLines', () => {
  it('prints the six registered lines of a paid record', () => {
    const fixture = validFixture();
    const record = recordOf({
      recovered: 9,
      items: [coverageItem('t00', '2023-05-01: the user bought a detail.', '2023-05-01: detail', ['t00#x0000.0000'])],
    });
    const lines = oracleBreadthLines(record, fixture);
    expect(lines).toHaveLength(6);
    expect(lines[0]).toBe('metric: longmemeval-oracle-breadth@gold-evidence@22-task-paid/1');
    expect(lines[1]).toContain('breadth: 22 targets, 69 gold sessions (mean 3.14), 21 multi-session, goldAtK k=1..5: 22/43/55/64/69');
    expect(lines[2]).toBe('calls: 113 / 140, CNY 0.1234 / 0.60, stop completed');
    expect(lines[3]).toBe('recovered: 9 of 22, projected 1.8 pp');
    expect(lines[4]).toBe('coverage: answer tokens in notes 1 of 22, in pack 1 of 22, empty packs 0 of 22');
    expect(lines[5]).toContain('decision: breadth-confirmed');
  });
});
