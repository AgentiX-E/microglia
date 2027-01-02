import { describe, expect, it } from 'vitest';
import {
  LME_READ_GATE_ANSWER_NOTES,
  LME_READ_GATE_CUES,
  LME_READ_GATE_FIXTURE_REL,
  LME_READ_GATE_FIXTURE_SCHEMA,
  LME_READ_GATE_JACCARD,
  LME_READ_GATE_LIMIT,
  LME_READ_GATE_LIMITATIONS,
  LME_READ_GATE_MAX_CHARS,
  LME_READ_GATE_METRIC,
  LME_READ_GATE_NOTES,
  LME_READ_GATE_P0_ANSWER,
  LME_READ_GATE_P0_CANDIDATES,
  LME_READ_GATE_P0_EMPTY,
  LME_READ_GATE_P0_RENDERED,
  LME_READ_GATE_POLICIES,
  LME_READ_GATE_SCHEMA,
  LME_READ_GATE_SIMULATED,
  LME_READ_GATE_TASKS,
  buildReadGateRecord,
  candidateIndexesFor,
  checkReadGateRecord,
  cueStemsFor,
  deriveReadGateFixture,
  fuzzyJaccard,
  rankedIndexesFor,
  readGateLines,
  readGateOutcomeOf,
  trigramsOf,
  validateReadGateFixture,
  type GatePolicy,
  type GateRow,
  type PolicyCounts,
  type PolicyTotals,
  type ReadGateFixture,
  type ReadGateVerdicts,
} from '../longmemeval-read-gate-relaxation.js';
import { deriveReadLossFixture } from '../longmemeval-read-loss-anatomy.js';
import { packOfNotesWithHits } from '../longmemeval-extract-pilot.js';
import { longMemEvalTasks } from '../memory-lane-adapters.js';

const PROVENANCE = {
  releaseSha256: 'a'.repeat(64),
  probeFixtureSha256: 'b'.repeat(64),
  probeRecordSha256: 'c'.repeat(64),
};

const ZETA_NOTES = ['The user keeps three goldfish in a tank.', 'The user enjoys jazz music.'];
const ALPHA_NOTES = ['The user practised a bowed string instrument on Tuesday.'];

function syntheticTasks(): {
  readonly tasks: readonly Record<string, unknown>[];
  readonly selected: readonly Record<string, unknown>[];
} {
  return {
    tasks: [
      {
        question_id: 'alpha',
        question_type: 'single-session-user',
        question: 'What instrument did I practise on Tuesday?',
        question_date: '2023-06-02',
        answer: 'cello',
        answer_session_ids: ['s-a1'],
        haystack_dates: ['2023-05-02'],
        haystack_session_ids: ['s-a1'],
        haystack_sessions: [[{ role: 'user', content: 'I practised the cello for an hour.' }]],
      },
      {
        question_id: 'zeta',
        question_type: 'multi-session',
        question: 'How many goldfish live in my aquarium?',
        question_date: '2023-06-01',
        answer: 'three goldfish',
        answer_session_ids: ['s-z1'],
        haystack_dates: ['2023-05-01'],
        haystack_session_ids: ['s-z1'],
        haystack_sessions: [[{ role: 'user', content: 'I keep three goldfish in my aquarium.' }]],
      },
    ],
    selected: [
      { id: 'alpha', sessionId: 's-a1', statement: 'I practised the cello for an hour.', chars: 38, coveredR506Recovery: false },
      { id: 'zeta', sessionId: 's-z1', statement: 'I keep three goldfish in my aquarium.', chars: 38, coveredR506Recovery: false },
    ],
  };
}

async function syntheticRecord(): Promise<Record<string, unknown>> {
  const tasks = longMemEvalTasks(syntheticTasks().tasks);
  const items = [];
  for (const task of tasks) {
    const notes = task.id === 'zeta' ? ZETA_NOTES : ALPHA_NOTES;
    const { pack } = await packOfNotesWithHits(task, [notes]);
    items.push({
      id: task.id,
      coverageClass: task.id === 'zeta' ? 'truncated' : 'numeric',
      sessions: 1,
      extraction: [{ promptSha256: 'd'.repeat(64), reply: notes.join('\n') }],
      notes: notes.length,
      pack,
    });
  }
  return { items };
}

async function syntheticLossFixture(): Promise<Record<string, unknown>> {
  return (await deriveReadLossFixture(syntheticTasks(), await syntheticRecord(), PROVENANCE)) as unknown as Record<
    string,
    unknown
  >;
}

// --- 22-row valid fixture builders -------------------------------------------------------------

const TOTAL_NOTES = 193;
const NOTES_BY_ROW = Array.from({ length: LME_READ_GATE_TASKS }, (_, index) => (index < 17 ? 9 : 8));
const P0_RENDERED_BY_ROW = Array.from({ length: LME_READ_GATE_TASKS }, (_, index) =>
  index < 7 ? 0 : index < 11 ? 4 : 3,
);
const ANSWER_IN_NOTES_ROWS = 4;
const ANSWER_IN_SESSION_ROWS = 9;

function counts(candidates: number, rendered: number, answerInPack: boolean): PolicyCounts {
  return { candidates, hits: candidates, rendered, packChars: rendered * 60, answerInPack };
}

function gateRow(index: number): GateRow {
  const notes = NOTES_BY_ROW[index]!;
  const p0Rendered = P0_RENDERED_BY_ROW[index]!;
  const answerInNotes = index < ANSWER_IN_NOTES_ROWS;
  const p0: PolicyCounts = {
    candidates: p0Rendered,
    hits: p0Rendered,
    rendered: p0Rendered,
    packChars: p0Rendered * 60,
    answerInPack: answerInNotes && index < ANSWER_IN_NOTES_ROWS,
  };
  const policies: Record<GatePolicy, PolicyCounts> = {
    'P0-gate': p0,
    'P1-all-notes': counts(notes, notes, answerInNotes),
    'P2-fuzzy-gate': counts(notes - 4, notes - 4, answerInNotes),
    'P3-question-cue': counts(notes - 2, notes - 2, answerInNotes),
  };
  return {
    id: `task-${String(index).padStart(2, '0')}`,
    coverageClass: index % 2 === 0 ? 'truncated' : 'numeric',
    questionType: index % 3 === 0 ? 'temporal-reasoning' : 'multi-session',
    notes,
    answerInSession: index < ANSWER_IN_SESSION_ROWS,
    answerInNotes,
    policies,
  };
}

function validFixture(): ReadGateFixture {
  return {
    schema: LME_READ_GATE_FIXTURE_SCHEMA,
    dataset: {
      name: 'LongMemEval-S read-gate relaxation slice (22 paid k=1 probe tasks)',
      tasks: LME_READ_GATE_TASKS,
      notes: TOTAL_NOTES,
      releaseSha256: 'a'.repeat(64),
    },
    provenance: PROVENANCE,
    checks: { tasks: LME_READ_GATE_TASKS, p0Reproduced: LME_READ_GATE_TASKS },
    rows: Array.from({ length: LME_READ_GATE_TASKS }, (_, index) => gateRow(index)),
  };
}

function mutated(edit: (fixture: { rows: Record<string, unknown>[] } & Record<string, unknown>) => void): unknown {
  const clone = structuredClone(validFixture()) as unknown as { rows: Record<string, unknown>[] } & Record<
    string,
    unknown
  >;
  edit(clone);
  return clone;
}

function policyOf(row: Record<string, unknown>, policy: GatePolicy): Record<string, unknown> {
  return (row['policies'] as Record<string, unknown>)[policy] as Record<string, unknown>;
}

const BASE_VERDICTS: ReadGateVerdicts = {
  funnelConsistent: true,
  p0Reproduced: true,
  allNotesRender: true,
  sessionCoversNotes: true,
  anyPolicyGains: false,
};

describe('R522 read-gate relaxation constants', () => {
  it('commits the registered metric, schema, slice size and policy list', () => {
    expect(LME_READ_GATE_SCHEMA).toBe('microglia.longmemeval-read-gate-relaxation/1');
    expect(LME_READ_GATE_METRIC).toBe('longmemeval-read-gate-relaxation@four-policies@zero-call/1');
    expect(LME_READ_GATE_FIXTURE_SCHEMA).toBe('microglia.longmemeval-read-gate-relaxation-fixture/1');
    expect(LME_READ_GATE_FIXTURE_REL).toBe('eval/fixtures/longmemeval-read-gate-relaxation-r522.json');
    expect(LME_READ_GATE_TASKS).toBe(22);
    expect(LME_READ_GATE_NOTES).toBe(193);
    expect(LME_READ_GATE_P0_CANDIDATES).toBe(49);
    expect(LME_READ_GATE_P0_RENDERED).toBe(49);
    expect(LME_READ_GATE_P0_EMPTY).toBe(7);
    expect(LME_READ_GATE_P0_ANSWER).toBe(4);
    expect(LME_READ_GATE_ANSWER_NOTES).toBe(4);
    expect(LME_READ_GATE_JACCARD).toBe(0.05);
    expect(LME_READ_GATE_LIMIT).toBe(48);
    expect(LME_READ_GATE_MAX_CHARS).toBe(48_000);
    expect([...LME_READ_GATE_POLICIES]).toEqual(['P0-gate', 'P1-all-notes', 'P2-fuzzy-gate', 'P3-question-cue']);
    expect([...LME_READ_GATE_SIMULATED]).toEqual(['P1-all-notes', 'P2-fuzzy-gate', 'P3-question-cue']);
    expect(LME_READ_GATE_LIMITATIONS.length).toBeGreaterThanOrEqual(5);
  });

  it('fixes a six-row cue table whose last row is the fallback', () => {
    expect(LME_READ_GATE_CUES).toHaveLength(6);
    expect(LME_READ_GATE_CUES[5]!.leads).toEqual([]);
    expect(LME_READ_GATE_CUES[5]!.fallback).toBe(true);
    expect(LME_READ_GATE_CUES.filter((row) => row.fallback === true)).toHaveLength(1);
  });
});

describe('trigramsOf', () => {
  it('takes character 3-grams of each content token', () => {
    expect([...trigramsOf('goldfish')].sort()).toEqual(
      ['gol', 'old', 'ldf', 'dfi', 'fis', 'ish'].sort(),
    );
  });

  it('keeps a token shorter than three characters as itself', () => {
    expect([...trigramsOf('up go')].sort()).toEqual(['go', 'up']);
  });

  it('is empty for text with no content tokens', () => {
    expect(trigramsOf('the of and').size).toBe(0);
  });

  it('drops stopwords so they cannot contribute grams', () => {
    expect(trigramsOf('the goldfish')).toEqual(trigramsOf('goldfish'));
  });
});

describe('fuzzyJaccard', () => {
  it('returns 1 for identical text', () => {
    expect(fuzzyJaccard('goldfish aquarium', 'goldfish aquarium')).toBe(1);
  });

  it('returns 0 when either side has no content tokens', () => {
    expect(fuzzyJaccard('', 'goldfish')).toBe(0);
    expect(fuzzyJaccard('the of', 'goldfish')).toBe(0);
  });

  it('scores a morphological variant above zero but below one', () => {
    const score = fuzzyJaccard('I practised the cello', 'practising a cello');
    expect(score).toBeGreaterThan(0);
    expect(score).toBeLessThan(1);
  });
});

describe('cueStemsFor', () => {
  it('maps a who-question to its person cues', () => {
    const stems = cueStemsFor('Who did I go with?');
    expect(stems).toContain('friend');
    expect(stems).toContain('sister');
  });

  it('maps when, what year, what date and how long to the date row', () => {
    expect(cueStemsFor('When did I move?')).toEqual(cueStemsFor('What year did I move?'));
    expect(cueStemsFor('What date did I move?')).toEqual(cueStemsFor('When did I move?'));
    expect(cueStemsFor('How long did the trip take?')).toEqual(cueStemsFor('When did I move?'));
  });

  it('maps how many and how much to the count row', () => {
    expect(cueStemsFor('How many goldfish do I keep?')).toEqual(cueStemsFor('How much did it cost?'));
  });

  it('maps where, why and the remaining interrogatives to their own rows', () => {
    expect(cueStemsFor('Where did I stay?')).toContain('hotel');
    expect(cueStemsFor('Why did I leave?')).toContain('reason');
    expect(cueStemsFor('What did I buy?')).toContain('bought');
    expect(cueStemsFor('What did I buy?')).toEqual(cueStemsFor('Which one did I choose?'));
  });

  it('matches only a leading interrogative, so a mid-sentence word does not pick a row', () => {
    expect(cueStemsFor('Tell me who came')).toEqual(cueStemsFor('What did I buy?'));
  });

  it('normalises whitespace and case before matching', () => {
    expect(cueStemsFor('  WHO   did I go with? ')).toEqual(cueStemsFor('who did I go with?'));
  });

  it('handles a question that is exactly the interrogative', () => {
    expect(cueStemsFor('who')).toEqual(cueStemsFor('who '));
  });
});

describe('candidateIndexesFor', () => {
  const question = 'What instrument did I practise on Tuesday?';
  const notes = ALPHA_NOTES.concat('The user enjoys jazz music.');

  it('admits every index under P1', () => {
    expect(candidateIndexesFor('P1-all-notes', question, notes)).toEqual([0, 1]);
  });

  it('admits by character-3-gram Jaccard under P2', () => {
    const admits = candidateIndexesFor('P2-fuzzy-gate', question, notes);
    expect(admits).toContain(0);
    expect(admits).not.toContain(1);
  });

  it('admits on a shared question stem under P3', () => {
    expect(candidateIndexesFor('P3-question-cue', question, notes)).toEqual([0]);
  });

  it('admits a note that only shares a cue stem under P3', () => {
    const who = 'Who did I go with to the concert?';
    const cueOnly = ['The user travelled with their sister.'];
    expect(candidateIndexesFor('P3-question-cue', who, cueOnly)).toEqual([0]);
  });

  it('admits nothing under P2 when no note reaches the threshold', () => {
    expect(candidateIndexesFor('P2-fuzzy-gate', 'Who did I go with?', ['The user enjoys jazz music.'])).toEqual([]);
  });
});

describe('rankedIndexesFor', () => {
  it('orders by shared stem count then by note index', () => {
    const question = 'How many goldfish live in my aquarium?';
    const notes = ['jazz music', 'goldfish aquarium', 'goldfish tank'];
    expect(rankedIndexesFor(question, notes, [2, 1, 0])).toEqual([1, 2, 0]);
  });

  it('keeps note index order when all candidates tie', () => {
    const notes = ['jazz music', 'pottery class'];
    expect(rankedIndexesFor('What did I do?', notes, [1, 0])).toEqual([0, 1]);
  });

  it('returns an empty list for an empty candidate set', () => {
    expect(rankedIndexesFor('What did I do?', ['jazz music'], [])).toEqual([]);
  });
});

describe('deriveReadGateFixture', () => {
  it('derives every row from the committed artefacts without a call', async () => {
    const loss = await syntheticLossFixture();
    const fixture = await deriveReadGateFixture(syntheticTasks(), await syntheticRecord(), loss, PROVENANCE);
    expect(fixture.schema).toBe(LME_READ_GATE_FIXTURE_SCHEMA);
    expect(fixture.dataset.tasks).toBe(2);
    expect(fixture.dataset.notes).toBe(ZETA_NOTES.length + ALPHA_NOTES.length);
    expect(fixture.checks).toEqual({ tasks: 2, p0Reproduced: 2 });
    expect(fixture.rows.map((entry) => entry.id)).toEqual(['alpha', 'zeta']);

    const zeta = fixture.rows[1]!;
    expect(zeta.notes).toBe(2);
    expect(zeta.answerInSession).toBe(true);
    expect(zeta.answerInNotes).toBe(true);
    expect(zeta.coverageClass).toBe('truncated');
    expect(zeta.questionType).toBe('multi-session');
    expect(zeta.policies['P0-gate'].candidates).toBe(1);
    expect(zeta.policies['P1-all-notes'].rendered).toBe(2);
    expect(zeta.policies['P1-all-notes'].answerInPack).toBe(true);

    const alpha = fixture.rows[0]!;
    expect(alpha.policies['P0-gate'].candidates).toBe(1);
    expect(alpha.answerInSession).toBe(true);
    expect(alpha.answerInNotes).toBe(false);
    expect(alpha.policies['P1-all-notes'].answerInPack).toBe(false);
    expect(alpha.policies['P3-question-cue'].candidates).toBeGreaterThanOrEqual(alpha.policies['P0-gate'].candidates);
  });

  it('records answerInSession false when the session quotes no answer token', async () => {
    const tasks = syntheticTasks();
    const selected = tasks.selected.map((entry) => ({ ...entry, statement: 'I practised the violin for an hour.' }));
    const fixture = await deriveReadGateFixture(
      { tasks: tasks.tasks, selected },
      await syntheticRecord(),
      await syntheticLossFixture(),
      PROVENANCE,
    );
    const alpha = fixture.rows.find((entry) => entry.id === 'alpha')!;
    expect(alpha.answerInSession).toBe(false);
    expect(alpha.policies['P1-all-notes'].answerInPack).toBe(false);
  });

  it('treats an answer with no content tokens as never present', async () => {
    const tasks = syntheticTasks();
    const patched = {
      tasks: tasks.tasks.map((task, index) => (index === 0 ? { ...task, answer: 'the of' } : task)),
      selected: tasks.selected,
    };
    const fixture = await deriveReadGateFixture(
      patched,
      await syntheticRecord(),
      await syntheticLossFixture(),
      PROVENANCE,
    );
    const alpha = fixture.rows.find((entry) => entry.id === 'alpha')!;
    expect(alpha.answerInSession).toBe(false);
    expect(alpha.answerInNotes).toBe(false);
    expect(alpha.policies['P1-all-notes'].answerInPack).toBe(false);
  });

  it('refuses a probe fixture that carries no tasks at all', async () => {
    await expect(
      deriveReadGateFixture({ tasks: [], selected: [] }, await syntheticRecord(), await syntheticLossFixture(), PROVENANCE),
    ).rejects.toThrow(/no tasks/);
  });

  it('refuses a selected list that repeats a task', async () => {
    const tasks = syntheticTasks();
    await expect(
      deriveReadGateFixture(
        { tasks: tasks.tasks, selected: [tasks.selected[0]!, tasks.selected[0]!] },
        await syntheticRecord(),
        await syntheticLossFixture(),
        PROVENANCE,
      ),
    ).rejects.toThrow(/selected repeats/);
  });

  it('refuses a probe record that repeats a task', async () => {
    const record = await syntheticRecord();
    const items = record['items'] as Record<string, unknown>[];
    items.push(items[0]!);
    await expect(
      deriveReadGateFixture(syntheticTasks(), record, await syntheticLossFixture(), PROVENANCE),
    ).rejects.toThrow(/items repeats/);
  });

  it('refuses a read-loss fixture that repeats a task', async () => {
    const loss = await syntheticLossFixture();
    const rows = loss['rows'] as Record<string, unknown>[];
    rows.push(rows[0]!);
    await expect(
      deriveReadGateFixture(syntheticTasks(), await syntheticRecord(), loss, PROVENANCE),
    ).rejects.toThrow(/read-loss fixture.rows repeats/);
  });

  it('refuses a probe record row whose task the fixture does not carry', async () => {
    const record = await syntheticRecord();
    (record['items'] as Record<string, unknown>[]).push({
      id: 'ghost',
      coverageClass: 'numeric',
      extraction: [{ promptSha256: 'd'.repeat(64), reply: 'x' }],
      pack: { rendered: '', ids: [] },
    });
    await expect(
      deriveReadGateFixture(syntheticTasks(), record, await syntheticLossFixture(), PROVENANCE),
    ).rejects.toThrow(/ghost has no task/);
  });

  it('refuses a read-loss row whose task the fixture does not carry', async () => {
    const loss = await syntheticLossFixture();
    const rows = loss['rows'] as Record<string, unknown>[];
    rows.push({ ...rows[0]!, id: 'ghost' });
    await expect(
      deriveReadGateFixture(syntheticTasks(), await syntheticRecord(), loss, PROVENANCE),
    ).rejects.toThrow(/read-loss row ghost has no task/);
  });

  it('refuses a task the probe record has no row for', async () => {
    const record = await syntheticRecord();
    record['items'] = (record['items'] as Record<string, unknown>[]).filter((entry) => entry['id'] === 'alpha');
    await expect(
      deriveReadGateFixture(syntheticTasks(), record, await syntheticLossFixture(), PROVENANCE),
    ).rejects.toThrow(/probe record has no row/);
  });

  it('refuses a task the selected list does not name', async () => {
    const tasks = syntheticTasks();
    await expect(
      deriveReadGateFixture(
        { tasks: tasks.tasks, selected: [tasks.selected[0]!] },
        await syntheticRecord(),
        await syntheticLossFixture(),
        PROVENANCE,
      ),
    ).rejects.toThrow(/selected has no row/);
  });

  it('refuses a task the read-loss fixture has no row for', async () => {
    const loss = await syntheticLossFixture();
    loss['rows'] = (loss['rows'] as Record<string, unknown>[]).filter((entry) => entry['id'] === 'alpha');
    await expect(
      deriveReadGateFixture(syntheticTasks(), await syntheticRecord(), loss, PROVENANCE),
    ).rejects.toThrow(/read-loss fixture has no row/);
  });

  it('refuses a pack whose rendered text is not a string', async () => {
    const record = await syntheticRecord();
    const item = (record['items'] as Record<string, unknown>[])[0]!;
    item['pack'] = { ...(item['pack'] as Record<string, unknown>), rendered: 7 };
    await expect(
      deriveReadGateFixture(syntheticTasks(), record, await syntheticLossFixture(), PROVENANCE),
    ).rejects.toThrow(/rendered must be a string/);
  });

  it('refuses an extraction list that does not carry exactly one reply', async () => {
    const record = await syntheticRecord();
    const item = (record['items'] as Record<string, unknown>[])[0]!;
    item['extraction'] = [];
    await expect(
      deriveReadGateFixture(syntheticTasks(), record, await syntheticLossFixture(), PROVENANCE),
    ).rejects.toThrow(/one extraction reply/);
  });

  it('refuses a probe record that carries no items array', async () => {
    await expect(
      deriveReadGateFixture(syntheticTasks(), {}, await syntheticLossFixture(), PROVENANCE),
    ).rejects.toThrow(/items must be an array/);
  });

  it('refuses a probe fixture that carries no tasks array', async () => {
    await expect(
      deriveReadGateFixture({ selected: [] }, await syntheticRecord(), await syntheticLossFixture(), PROVENANCE),
    ).rejects.toThrow(/tasks must be an array/);
  });

  it('refuses a pack the shipped pipeline does not reproduce', async () => {
    const record = await syntheticRecord();
    const item = (record['items'] as Record<string, unknown>[])[0]!;
    const pack = item['pack'] as Record<string, unknown>;
    item['pack'] = { ...pack, ids: [...(pack['ids'] as string[]), 'extra'] };
    await expect(
      deriveReadGateFixture(syntheticTasks(), record, await syntheticLossFixture(), PROVENANCE),
    ).rejects.toThrow(/does not reproduce the committed pack/);
  });

  it('refuses a row whose P0 does not reproduce the committed R521 row', async () => {
    const loss = await syntheticLossFixture();
    const rows = loss['rows'] as Record<string, unknown>[];
    const alphaRow = rows.find((entry) => entry['id'] === 'alpha')!;
    alphaRow['candidates'] = (alphaRow['candidates'] as number) + 1;
    await expect(
      deriveReadGateFixture(syntheticTasks(), await syntheticRecord(), loss, PROVENANCE),
    ).rejects.toThrow(/P0 does not reproduce the committed R521 row/);
  });
});

describe('validateReadGateFixture', () => {
  it('accepts the 22-row fixture', () => {
    const fixture = validateReadGateFixture(validFixture());
    expect(fixture.rows).toHaveLength(LME_READ_GATE_TASKS);
    expect(fixture.dataset.notes).toBe(TOTAL_NOTES);
  });

  it('rejects a blank string field', () => {
    expect(() => validateReadGateFixture(mutated((f) => ((f['dataset'] as Record<string, unknown>)['name'] = '   ')))).toThrow(
      /must be a non-empty string/,
    );
  });

  it('rejects a non-object fixture', () => {
    expect(() => validateReadGateFixture(null)).toThrow(/must be an object/);
  });

  it('rejects a wrong schema tag', () => {
    expect(() => validateReadGateFixture(mutated((f) => (f['schema'] = 'other')))).toThrow(/schema must be/);
  });

  it('rejects a dataset with the wrong task count or note count', () => {
    expect(() => validateReadGateFixture(mutated((f) => ((f['dataset'] as Record<string, unknown>)['tasks'] = 21)))).toThrow(
      /dataset header must carry/,
    );
    expect(() => validateReadGateFixture(mutated((f) => ((f['dataset'] as Record<string, unknown>)['notes'] = 192)))).toThrow(
      /dataset header must carry/,
    );
  });

  it('rejects a checks block that disagrees with the slice size', () => {
    expect(() => validateReadGateFixture(mutated((f) => ((f['checks'] as Record<string, unknown>)['tasks'] = 21)))).toThrow(
      /checks.tasks must be/,
    );
    expect(
      () => validateReadGateFixture(mutated((f) => ((f['checks'] as Record<string, unknown>)['p0Reproduced'] = 23))),
    ).toThrow(/cannot exceed/);
  });

  it('rejects a row count other than the registered slice size', () => {
    expect(() => validateReadGateFixture(mutated((f) => f.rows.pop()))).toThrow(/rows must carry 22 tasks/);
  });

  it('rejects a repeated task id', () => {
    expect(() =>
      validateReadGateFixture(
        mutated((f) => {
          (f.rows[1] as Record<string, unknown>)['id'] = (f.rows[0] as Record<string, unknown>)['id'];
        }),
      ),
    ).toThrow(/rows repeat task/);
  });

  it('rejects a row that breaks the fold on any policy', () => {
    expect(() =>
      validateReadGateFixture(
        mutated((f) => {
          policyOf(f.rows[0]!, 'P1-all-notes')['rendered'] = 99;
        }),
      ),
    ).toThrow(/breaks the fold/);
    expect(() =>
      validateReadGateFixture(
        mutated((f) => {
          policyOf(f.rows[0]!, 'P2-fuzzy-gate')['candidates'] = 99;
        }),
      ),
    ).toThrow(/breaks the fold/);
  });

  it('rejects a policy that claims an answer the notes do not carry', () => {
    expect(() =>
      validateReadGateFixture(
        mutated((f) => {
          const row = f.rows[6] as Record<string, unknown>;
          row['answerInNotes'] = false;
          for (const policy of LME_READ_GATE_POLICIES) policyOf(row, policy)['answerInPack'] = true;
        }),
      ),
    ).toThrow(/claims an answer the notes do not carry/);
  });

  it('rejects a boolean field that is not a boolean', () => {
    expect(() =>
      validateReadGateFixture(mutated((f) => ((f.rows[0] as Record<string, unknown>)['answerInSession'] = 'yes'))),
    ).toThrow(/must be a boolean/);
    expect(() =>
      validateReadGateFixture(
        mutated((f) => {
          policyOf(f.rows[0]!, 'P0-gate')['answerInPack'] = 1;
        }),
      ),
    ).toThrow(/must be a boolean/);
  });

  it('rejects a non-integer count', () => {
    expect(() =>
      validateReadGateFixture(mutated((f) => ((f.rows[0] as Record<string, unknown>)['notes'] = 8.5))),
    ).toThrow(/non-negative integer/);
    expect(() =>
      validateReadGateFixture(
        mutated((f) => {
          policyOf(f.rows[0]!, 'P0-gate')['hits'] = -1;
        }),
      ),
    ).toThrow(/non-negative integer/);
  });
});

describe('readGateOutcomeOf', () => {
  it('reads a gain on any policy as gate-bound', () => {
    expect(readGateOutcomeOf({ ...BASE_VERDICTS, anyPolicyGains: true })).toBe('gate-bound');
  });

  it('reads an inert gate over a covering session as write-bound', () => {
    expect(readGateOutcomeOf({ ...BASE_VERDICTS })).toBe('write-bound');
  });

  it('reads a broken funnel or an unreproduced baseline as unresolved', () => {
    expect(readGateOutcomeOf({ ...BASE_VERDICTS, funnelConsistent: false })).toBe('unresolved');
    expect(readGateOutcomeOf({ ...BASE_VERDICTS, p0Reproduced: false })).toBe('unresolved');
  });

  it('reads a budget-bound all-notes policy as unresolved', () => {
    expect(readGateOutcomeOf({ ...BASE_VERDICTS, allNotesRender: false })).toBe('unresolved');
  });

  it('reads a session that does not cover the notes as unresolved', () => {
    expect(readGateOutcomeOf({ ...BASE_VERDICTS, sessionCoversNotes: false })).toBe('unresolved');
  });
});

describe('buildReadGateRecord', () => {
  it('recomputes every total and the stage table from the rows', () => {
    const record = buildReadGateRecord(validFixture());
    expect(record.schema).toBe(LME_READ_GATE_SCHEMA);
    expect(record.metric).toBe(LME_READ_GATE_METRIC);
    expect(record.dataset.notes).toBe(TOTAL_NOTES);
    expect(record.stage).toEqual({
      answerInSession: ANSWER_IN_SESSION_ROWS,
      answerInNotes: ANSWER_IN_NOTES_ROWS,
      answerInPackAllNotes: ANSWER_IN_NOTES_ROWS,
    });
    const p0 = record.policies['P0-gate'];
    expect(p0).toEqual({
      candidates: LME_READ_GATE_P0_CANDIDATES,
      hits: LME_READ_GATE_P0_RENDERED,
      rendered: LME_READ_GATE_P0_RENDERED,
      emptyPacks: LME_READ_GATE_P0_EMPTY,
      packChars: (4 * 4 + 11 * 3) * 60,
      answerInPack: LME_READ_GATE_P0_ANSWER,
    });
    const p1 = record.policies['P1-all-notes'];
    expect(p1.candidates).toBe(TOTAL_NOTES);
    expect(p1.rendered).toBe(TOTAL_NOTES);
    expect(p1.emptyPacks).toBe(0);
    expect(p1.answerInPack).toBe(ANSWER_IN_NOTES_ROWS);
    expect(record.policies['P2-fuzzy-gate'].candidates).toBe(TOTAL_NOTES - 4 * LME_READ_GATE_TASKS);
    expect(record.policies['P3-question-cue'].candidates).toBe(TOTAL_NOTES - 2 * LME_READ_GATE_TASKS);
    expect(record.cost).toEqual({ calls: 0, cny: 0 });
    expect(record.checks).toEqual({ tasks: LME_READ_GATE_TASKS, p0Reproduced: LME_READ_GATE_TASKS });
    expect(record.limitations).toBe(LME_READ_GATE_LIMITATIONS);
  });

  it('reads the registered write-bound outcome on the committed shape', () => {
    const record = buildReadGateRecord(validFixture());
    expect(record.verdicts).toEqual({
      funnelConsistent: true,
      p0Reproduced: true,
      allNotesRender: true,
      sessionCoversNotes: true,
      anyPolicyGains: false,
    });
    expect(record.outcome).toBe('write-bound');
    expect(record.reason).toContain('answer token in session 9 -> in notes 4 -> in pack(all notes) 4');
    expect(record.reason).toContain('outcome write-bound');
  });

  it('reads gate-bound when a relaxed policy surfaces an answer P0 did not', () => {
    const fixture = mutated((f) => {
      const row = f.rows[5] as Record<string, unknown>;
      row['answerInNotes'] = true;
      policyOf(row, 'P1-all-notes')['answerInPack'] = true;
    });
    const record = buildReadGateRecord(fixture);
    expect(record.verdicts.anyPolicyGains).toBe(true);
    expect(record.outcome).toBe('gate-bound');
  });

  it('does not read a gain from P0 itself', () => {
    const fixture = mutated((f) => {
      const row = f.rows[5] as Record<string, unknown>;
      row['answerInNotes'] = true;
      policyOf(row, 'P0-gate')['answerInPack'] = true;
    });
    expect(buildReadGateRecord(fixture).verdicts.anyPolicyGains).toBe(false);
  });

  it('reads unresolved when the P0 totals drift from the R521 baseline', () => {
    const fixture = mutated((f) => {
      const row = f.rows[7] as Record<string, unknown>;
      for (const key of ['candidates', 'hits', 'rendered']) policyOf(row, 'P0-gate')[key] = 3;
    });
    const record = buildReadGateRecord(fixture);
    expect(record.policies['P0-gate'].rendered).toBe(48);
    expect(record.verdicts.funnelConsistent).toBe(false);
    expect(record.outcome).toBe('unresolved');
  });

  it('reads unresolved when the baseline was not reproduced on every task', () => {
    const fixture = mutated((f) => ((f['checks'] as Record<string, unknown>)['p0Reproduced'] = 21));
    const record = buildReadGateRecord(fixture);
    expect(record.verdicts.p0Reproduced).toBe(false);
    expect(record.outcome).toBe('unresolved');
  });

  it('reads unresolved when all-notes does not render every note', () => {
    const fixture = mutated((f) => {
      const row = f.rows[0] as Record<string, unknown>;
      policyOf(row, 'P1-all-notes')['rendered'] = 8;
      policyOf(row, 'P1-all-notes')['hits'] = 8;
    });
    const record = buildReadGateRecord(fixture);
    expect(record.policies['P1-all-notes'].rendered).toBe(TOTAL_NOTES - 1);
    expect(record.verdicts.allNotesRender).toBe(false);
    expect(record.outcome).toBe('unresolved');
  });

  it('reads unresolved when the session does not carry the answer either', () => {
    const fixture = mutated((f) => {
      for (const row of f.rows) (row as Record<string, unknown>)['answerInSession'] = false;
    });
    const record = buildReadGateRecord(fixture);
    expect(record.stage.answerInSession).toBe(0);
    expect(record.verdicts.sessionCoversNotes).toBe(false);
    expect(record.outcome).toBe('unresolved');
  });

  it('counts an empty P1 pack separately from an empty P0 pack', () => {
    const fixture = mutated((f) => {
      const row = f.rows[0] as Record<string, unknown>;
      policyOf(row, 'P1-all-notes')['rendered'] = 0;
      policyOf(row, 'P1-all-notes')['hits'] = 0;
      policyOf(row, 'P1-all-notes')['candidates'] = 0;
    });
    const record = buildReadGateRecord(fixture);
    expect(record.policies['P1-all-notes'].emptyPacks).toBe(1);
    expect(record.policies['P0-gate'].emptyPacks).toBe(LME_READ_GATE_P0_EMPTY);
  });

  it('rejects a fixture that does not validate before building', () => {
    expect(() => buildReadGateRecord({ schema: 'nope' })).toThrow(/schema must be/);
  });
});

describe('checkReadGateRecord', () => {
  it('accepts a record rebuilt from the same fixture byte for byte', () => {
    const fixture = validFixture();
    const record = buildReadGateRecord(fixture);
    expect(checkReadGateRecord(JSON.parse(JSON.stringify(record)), JSON.parse(JSON.stringify(fixture)))).toBe(true);
  });

  it('throws on a single drifted byte', () => {
    const fixture = validFixture();
    const record = JSON.parse(JSON.stringify(buildReadGateRecord(fixture))) as Record<string, unknown>;
    record['outcome'] = 'gate-bound';
    expect(() => checkReadGateRecord(record, fixture)).toThrow(/drifted/);
  });
});

describe('readGateLines', () => {
  it('prints one line per policy plus the stage and verdict lines', () => {
    const lines = readGateLines(buildReadGateRecord(validFixture()));
    expect(lines).toHaveLength(LME_READ_GATE_POLICIES.length + 3);
    expect(lines).toHaveLength(7);
    expect(lines[0]).toContain(LME_READ_GATE_METRIC);
    expect(lines[1]).toContain('in session 9 -> in notes 4 -> in pack(all notes) 4');
    expect(lines[2]).toContain('policy P0-gate: 49 candidates -> 49 hits -> 49 rendered, 7 empty packs');
    expect(lines[3]).toContain('policy P1-all-notes: 193 candidates -> 193 hits -> 193 rendered, 0 empty packs');
    expect(lines[6]).toContain('verdict: write-bound');
  });
});
