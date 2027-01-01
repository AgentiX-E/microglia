import { describe, expect, it } from 'vitest';
import {
  LME_READ_LOSS_EMPTY,
  LME_READ_LOSS_FIXTURE_REL,
  LME_READ_LOSS_FIXTURE_SCHEMA,
  LME_READ_LOSS_LIMITATIONS,
  LME_READ_LOSS_METRIC,
  LME_READ_LOSS_NOTES,
  LME_READ_LOSS_RENDERED,
  LME_READ_LOSS_SCHEMA,
  LME_READ_LOSS_SELECTOR_MISSES,
  LME_READ_LOSS_TASKS,
  answerTokensOf,
  buildReadLossAnatomyRecord,
  checkReadLossAnatomyRecord,
  deriveReadLossFixture,
  readLossAnatomyLines,
  readLossOutcomeOf,
  sharedStems,
  validateReadLossFixture,
  type ReadLossFixture,
  type ReadLossRow,
  type ReadLossVerdicts,
} from '../longmemeval-read-loss-anatomy.js';
import { packOfNotesWithHits } from '../longmemeval-extract-pilot.js';
import { longMemEvalTasks } from '../memory-lane-adapters.js';

const RENDERED = [4, 4, 4, 4, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 0, 0, 0, 0, 0, 0, 0] as const;
const NOTES = [9, 9, 9, 9, 9, 9, 9, 9, 9, 9, 9, 9, 9, 9, 9, 9, 9, 8, 8, 8, 8, 8] as const;

function row(index: number): ReadLossRow {
  const rendered = RENDERED[index]!;
  return {
    id: `task-${String(index).padStart(2, '0')}`,
    coverageClass: index % 2 === 0 ? 'truncated' : 'numeric',
    questionType: index % 3 === 0 ? 'temporal-reasoning' : 'multi-session',
    selectorGold: index < 4 || index === 21,
    notes: NOTES[index]!,
    admitted: NOTES[index]!,
    candidates: rendered,
    hits: rendered,
    rendered,
    packChars: rendered * 60,
    bridgeTokens: rendered === 0 ? 0 : 2,
    answerInNotes: index < 5,
    answerInPack: index < 5,
  };
}

function validFixture(): ReadLossFixture {
  return {
    schema: LME_READ_LOSS_FIXTURE_SCHEMA,
    dataset: {
      name: 'LongMemEval-S read-loss slice (22 paid k=1 probe tasks)',
      tasks: LME_READ_LOSS_TASKS,
      notes: LME_READ_LOSS_NOTES,
      rendered: LME_READ_LOSS_RENDERED,
      releaseSha256: 'a'.repeat(64),
    },
    provenance: {
      releaseSha256: 'a'.repeat(64),
      probeFixtureSha256: 'b'.repeat(64),
      probeRecordSha256: 'c'.repeat(64),
    },
    checks: { tasks: LME_READ_LOSS_TASKS, packsReproduced: LME_READ_LOSS_TASKS },
    rows: Array.from({ length: LME_READ_LOSS_TASKS }, (_, index) => row(index)),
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

const BASE_VERDICTS: ReadLossVerdicts = {
  funnelConsistent: true,
  packsReproduced: true,
  admissionSilent: true,
  renderingFaithful: true,
  candidacyDominates: true,
};

function syntheticTasks(): {
  readonly tasks: readonly Record<string, unknown>[];
  readonly selected: readonly Record<string, unknown>[];
} {
  return {
    tasks: [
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
    ],
    selected: [
      { id: 'alpha', sessionId: 's-a1', statement: 'x', chars: 1, coveredR506Recovery: false },
      { id: 'zeta', sessionId: 's-z1', statement: 'x', chars: 1, coveredR506Recovery: false },
    ],
  };
}

const ZETA_NOTES = ['The user keeps three goldfish in a tank.', 'The user enjoys jazz music.'];
const ALPHA_NOTES = ['The user practised a bowed string instrument on Tuesday.'];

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

const PROVENANCE = {
  releaseSha256: 'a'.repeat(64),
  probeFixtureSha256: 'b'.repeat(64),
  probeRecordSha256: 'c'.repeat(64),
};

describe('R521 read-loss anatomy constants', () => {
  it('commits the registered metric, schema and slice size', () => {
    expect(LME_READ_LOSS_SCHEMA).toBe('microglia.longmemeval-read-loss-anatomy/1');
    expect(LME_READ_LOSS_METRIC).toBe('longmemeval-read-loss-anatomy@note-funnel@zero-call/1');
    expect(LME_READ_LOSS_FIXTURE_SCHEMA).toBe('microglia.longmemeval-read-loss-anatomy-fixture/1');
    expect(LME_READ_LOSS_FIXTURE_REL).toBe('eval/fixtures/longmemeval-read-loss-anatomy-r521.json');
    expect(LME_READ_LOSS_TASKS).toBe(22);
    expect(LME_READ_LOSS_NOTES).toBe(193);
    expect(LME_READ_LOSS_RENDERED).toBe(49);
    expect(LME_READ_LOSS_EMPTY).toBe(7);
    expect(LME_READ_LOSS_SELECTOR_MISSES).toBe(6);
    expect(LME_READ_LOSS_LIMITATIONS.length).toBeGreaterThanOrEqual(5);
  });
});

describe('sharedStems', () => {
  it('returns the distinct stemmed tokens two texts share', () => {
    expect(sharedStems('How many goldfish live in my aquarium?', 'The user keeps goldfish in a tank.')).toEqual([
      'goldfish',
    ]);
  });

  it('matches inflections through the same Porter stem', () => {
    expect(sharedStems('What did she research last year?', 'The user researched adoption agencies.')).toEqual([
      'research',
    ]);
  });

  it('returns an empty list when the texts share no stemmed token', () => {
    expect(sharedStems('How many fish are in my aquariums?', 'The user enjoys jazz music.')).toEqual([]);
  });

  it('is symmetric on the shared token set', () => {
    const left = sharedStems('goldfish aquarium research', 'researching an aquarium of goldfish').sort();
    const right = sharedStems('researching an aquarium of goldfish', 'goldfish aquarium research').sort();
    expect(left).toEqual(right);
    expect(left).toHaveLength(3);
  });

  it('drops stopwords and single characters the way the lexical index does', () => {
    expect(sharedStems('a b c', 'a b c')).toEqual([]);
  });

  it('does not duplicate a stem shared by several query tokens', () => {
    expect(sharedStems('research researching researched', 'research')).toEqual(['research']);
  });
});

describe('answerTokensOf', () => {
  it('keeps content tokens and removes duplicates', () => {
    expect(answerTokensOf('my sister')).toEqual(['sister']);
    expect(answerTokensOf('sister sister')).toEqual(['sister']);
  });

  it('keeps numeric answers that carry no letters', () => {
    expect(answerTokensOf('43')).toEqual(['43']);
  });

  it('returns an empty list for an answer made only of stopwords', () => {
    expect(answerTokensOf('the of and')).toEqual([]);
  });
});

describe('deriveReadLossFixture', () => {
  it('derives every row from the probe fixture and record without a call', async () => {
    const fixture = await deriveReadLossFixture(syntheticTasks(), await syntheticRecord(), PROVENANCE);
    expect(fixture.schema).toBe(LME_READ_LOSS_FIXTURE_SCHEMA);
    expect(fixture.rows.map((entry) => entry.id)).toEqual(['alpha', 'zeta']);
    expect(fixture.checks).toEqual({ tasks: 2, packsReproduced: 2 });
    const zeta = fixture.rows[1]!;
    expect(zeta.notes).toBe(2);
    expect(zeta.admitted).toBe(2);
    expect(zeta.candidates).toBe(1);
    expect(zeta.hits).toBe(1);
    expect(zeta.rendered).toBe(1);
    expect(zeta.bridgeTokens).toBe(1);
    expect(zeta.selectorGold).toBe(true);
    expect(zeta.answerInNotes).toBe(true);
    expect(zeta.answerInPack).toBe(true);
    expect(zeta.packChars).toBeGreaterThan(0);
    expect(zeta.coverageClass).toBe('truncated');
    expect(zeta.questionType).toBe('multi-session');
  });

  it('counts a selector miss when the extracted session is not a gold session', async () => {
    const tasks = syntheticTasks();
    const fixture = await deriveReadLossFixture(
      { tasks: tasks.tasks, selected: [{ ...tasks.selected[1]!, sessionId: 'not-gold' }, tasks.selected[0]!] },
      await syntheticRecord(),
      PROVENANCE,
    );
    expect(fixture.rows.find((entry) => entry.id === 'zeta')!.selectorGold).toBe(false);
  });

  it('records a zero-overlap row with zero candidates, hits and rendered notes', async () => {
    const tasks = syntheticTasks();
    const record = await syntheticRecord();
    const alphaItem = (record['items'] as Record<string, unknown>[]).find((entry) => entry['id'] === 'alpha')!;
    alphaItem['extraction'] = [
      { promptSha256: 'd'.repeat(64), reply: 'The user enjoys jazz music.\nThe user likes pottery.' },
    ];
    const { pack } = await packOfNotesWithHits(
      longMemEvalTasks(tasks.tasks).find((task) => task.id === 'alpha')!,
      [['The user enjoys jazz music.', 'The user likes pottery.']],
    );
    alphaItem['pack'] = pack;
    const fixture = await deriveReadLossFixture(tasks, record, PROVENANCE);
    const alpha = fixture.rows[0]!;
    expect(alpha.notes).toBe(2);
    expect(alpha.candidates).toBe(0);
    expect(alpha.hits).toBe(0);
    expect(alpha.rendered).toBe(0);
    expect(alpha.packChars).toBe(0);
    expect(alpha.bridgeTokens).toBe(0);
    expect(alpha.answerInNotes).toBe(false);
    expect(alpha.answerInPack).toBe(false);
  });

  it('refuses a probe fixture that carries no tasks at all', async () => {
    await expect(
      deriveReadLossFixture({ tasks: [], selected: [] }, await syntheticRecord(), PROVENANCE),
    ).rejects.toThrow(/no tasks/);
  });

  it('refuses a selected list that repeats a task', async () => {
    const tasks = syntheticTasks();
    await expect(
      deriveReadLossFixture(
        { tasks: tasks.tasks, selected: [tasks.selected[0]!, tasks.selected[0]!] },
        await syntheticRecord(),
        PROVENANCE,
      ),
    ).rejects.toThrow(/selected repeats/);
  });

  it('refuses a probe record that repeats a task', async () => {
    const record = await syntheticRecord();
    const items = record['items'] as Record<string, unknown>[];
    items.push(items[0]!);
    await expect(deriveReadLossFixture(syntheticTasks(), record, PROVENANCE)).rejects.toThrow(/items repeats/);
  });

  it('refuses a pack whose rendered text is not a string', async () => {
    const record = await syntheticRecord();
    const item = (record['items'] as Record<string, unknown>[])[0]!;
    item['pack'] = { ...(item['pack'] as Record<string, unknown>), rendered: 7 };
    await expect(deriveReadLossFixture(syntheticTasks(), record, PROVENANCE)).rejects.toThrow(/rendered must be a string/);
  });

  it('refuses a probe fixture that carries no tasks array', async () => {
    await expect(
      deriveReadLossFixture({ selected: [] }, await syntheticRecord(), PROVENANCE),
    ).rejects.toThrow();
  });

  it('refuses a probe record that carries no items array', async () => {
    await expect(deriveReadLossFixture(syntheticTasks(), {}, PROVENANCE)).rejects.toThrow();
  });

  it('refuses a task the record has no row for', async () => {
    const record = await syntheticRecord();
    record['items'] = (record['items'] as Record<string, unknown>[]).filter((entry) => entry['id'] === 'alpha');
    await expect(deriveReadLossFixture(syntheticTasks(), record, PROVENANCE)).rejects.toThrow(/no row/);
  });

  it('refuses a row the fixture has no task for', async () => {
    const tasks = syntheticTasks();
    const record = await syntheticRecord();
    (record['items'] as Record<string, unknown>[]).push({
      id: 'ghost',
      coverageClass: 'numeric',
      extraction: [{ promptSha256: 'd'.repeat(64), reply: 'x' }],
      pack: { rendered: '', ids: [] },
    });
    await expect(deriveReadLossFixture(tasks, record, PROVENANCE)).rejects.toThrow();
  });

  it('refuses a task the selected list does not name', async () => {
    const tasks = syntheticTasks();
    const fixture = await deriveReadLossFixture(
      { tasks: tasks.tasks, selected: [tasks.selected[0]!] },
      await syntheticRecord(),
      PROVENANCE,
    ).catch((error: Error) => error);
    expect(fixture).toBeInstanceOf(Error);
  });

  it('refuses an extraction that does not carry exactly one reply', async () => {
    const record = await syntheticRecord();
    const item = (record['items'] as Record<string, unknown>[])[0]!;
    item['extraction'] = [
      { promptSha256: 'd'.repeat(64), reply: 'a' },
      { promptSha256: 'e'.repeat(64), reply: 'b' },
    ];
    await expect(deriveReadLossFixture(syntheticTasks(), record, PROVENANCE)).rejects.toThrow(/one extraction/);
  });

  it('refuses a model reply that does not reproduce the committed pack', async () => {
    const record = await syntheticRecord();
    const item = (record['items'] as Record<string, unknown>[])[0]!;
    item['pack'] = { rendered: '- tampered', ids: ['bogus'] };
    await expect(deriveReadLossFixture(syntheticTasks(), record, PROVENANCE)).rejects.toThrow(/pack/);
  });

  it('returns the provenance it was handed', async () => {
    const fixture = await deriveReadLossFixture(syntheticTasks(), await syntheticRecord(), PROVENANCE);
    expect(fixture.provenance).toEqual(PROVENANCE);
    expect(fixture.dataset.tasks).toBe(2);
    expect(fixture.dataset.notes).toBe(3);
    expect(fixture.dataset.rendered).toBe(2);
  });
});

describe('validateReadLossFixture', () => {
  it('returns the normalised fixture for a valid document', () => {
    const fixture = validateReadLossFixture(validFixture());
    expect(fixture.rows).toHaveLength(LME_READ_LOSS_TASKS);
    expect(fixture.checks.packsReproduced).toBe(LME_READ_LOSS_TASKS);
  });

  it('refuses a document that is not an object', () => {
    expect(() => validateReadLossFixture(null)).toThrow();
    expect(() => validateReadLossFixture([])).toThrow();
  });

  it('refuses the wrong schema', () => {
    expect(() => validateReadLossFixture(mutated((fixture) => (fixture['schema'] = 'x')))).toThrow(/schema/);
  });

  it('refuses a shifted dataset census', () => {
    expect(() => validateReadLossFixture(mutated((fixture) => ((fixture['dataset'] as Record<string, unknown>)['tasks'] = 21)))).toThrow();
    expect(() => validateReadLossFixture(mutated((fixture) => ((fixture['dataset'] as Record<string, unknown>)['notes'] = 192)))).toThrow();
    expect(() => validateReadLossFixture(mutated((fixture) => ((fixture['dataset'] as Record<string, unknown>)['rendered'] = 48)))).toThrow();
    expect(() => validateReadLossFixture(mutated((fixture) => ((fixture['dataset'] as Record<string, unknown>)['name'] = '')))).toThrow();
    expect(() => validateReadLossFixture(mutated((fixture) => ((fixture['dataset'] as Record<string, unknown>)['releaseSha256'] = '')))).toThrow();
  });

  it('refuses a missing provenance digest', () => {
    expect(() =>
      validateReadLossFixture(mutated((fixture) => delete (fixture['provenance'] as Record<string, unknown>)['probeRecordSha256'])),
    ).toThrow();
  });

  it('refuses a row count other than 22', () => {
    expect(() => validateReadLossFixture(mutated((fixture) => fixture.rows.pop()))).toThrow();
    expect(() => validateReadLossFixture(mutated((fixture) => fixture.rows.push(row(0))))).toThrow();
  });

  it('refuses a duplicate task id', () => {
    expect(() => validateReadLossFixture(mutated((fixture) => (fixture.rows[1]!['id'] = fixture.rows[0]!['id'])))).toThrow(/repeat/);
  });

  it('refuses an empty or malformed string field', () => {
    expect(() => validateReadLossFixture(mutated((fixture) => (fixture.rows[0]!['id'] = '')))).toThrow();
    expect(() => validateReadLossFixture(mutated((fixture) => (fixture.rows[0]!['coverageClass'] = 7)))).toThrow();
    expect(() => validateReadLossFixture(mutated((fixture) => (fixture.rows[0]!['questionType'] = '')))).toThrow();
  });

  it('refuses a negative or fractional count', () => {
    expect(() => validateReadLossFixture(mutated((fixture) => (fixture.rows[0]!['notes'] = -1)))).toThrow();
    expect(() => validateReadLossFixture(mutated((fixture) => (fixture.rows[0]!['packChars'] = 1.5)))).toThrow();
    expect(() => validateReadLossFixture(mutated((fixture) => (fixture.rows[0]!['bridgeTokens'] = -2)))).toThrow();
  });

  it('refuses a non-boolean flag', () => {
    expect(() => validateReadLossFixture(mutated((fixture) => (fixture.rows[0]!['selectorGold'] = 'yes')))).toThrow();
    expect(() => validateReadLossFixture(mutated((fixture) => (fixture.rows[0]!['answerInPack'] = 1)))).toThrow();
  });

  it('refuses every break in the monotone funnel', () => {
    expect(() => validateReadLossFixture(mutated((fixture) => (fixture.rows[0]!['rendered'] = 5)))).toThrow(/funnel/);
    expect(() =>
      validateReadLossFixture(
        mutated((fixture) => {
          fixture.rows[0]!['hits'] = 5;
          fixture.rows[0]!['candidates'] = 5;
          fixture.rows[0]!['rendered'] = 5;
        }),
      ),
    ).not.toThrow();
    expect(() =>
      validateReadLossFixture(
        mutated((fixture) => {
          fixture.rows[0]!['admitted'] = 3;
        }),
      ),
    ).toThrow(/funnel/);
    expect(() => validateReadLossFixture(mutated((fixture) => (fixture.rows[0]!['admitted'] = 10)))).toThrow(/funnel/);
  });

  it('refuses a reproduced-pack count outside the slice', () => {
    expect(() => validateReadLossFixture(mutated((fixture) => ((fixture['checks'] as Record<string, unknown>)['packsReproduced'] = -1)))).toThrow();
    expect(() => validateReadLossFixture(mutated((fixture) => ((fixture['checks'] as Record<string, unknown>)['packsReproduced'] = 23)))).toThrow();
    expect(() => validateReadLossFixture(mutated((fixture) => ((fixture['checks'] as Record<string, unknown>)['tasks'] = 21)))).toThrow();
  });

  it('accepts a reproduced-pack count below 22 and leaves the verdict to the record', () => {
    const fixture = validateReadLossFixture(
      mutated((fixture) => ((fixture['checks'] as Record<string, unknown>)['packsReproduced'] = 21)),
    );
    expect(buildReadLossAnatomyRecord(fixture).verdicts.packsReproduced).toBe(false);
  });
});

describe('readLossOutcomeOf', () => {
  it('names a candidacy-bound funnel when the bases hold', () => {
    expect(readLossOutcomeOf(BASE_VERDICTS)).toBe('candidacy-bound');
  });

  it('names a rendering-bound funnel when rank or budget loses a note', () => {
    expect(readLossOutcomeOf({ ...BASE_VERDICTS, renderingFaithful: false })).toBe('rendering-bound');
  });

  it('stays unresolved when the packs were not reproduced', () => {
    expect(readLossOutcomeOf({ ...BASE_VERDICTS, packsReproduced: false })).toBe('unresolved');
  });

  it('stays unresolved when candidacy is not the dominant loss', () => {
    expect(readLossOutcomeOf({ ...BASE_VERDICTS, candidacyDominates: false })).toBe('unresolved');
  });

  it('stays unresolved when the funnel is inconsistent or the gate spoke', () => {
    expect(readLossOutcomeOf({ ...BASE_VERDICTS, funnelConsistent: false })).toBe('unresolved');
    expect(readLossOutcomeOf({ ...BASE_VERDICTS, admissionSilent: false })).toBe('unresolved');
  });
});

describe('buildReadLossAnatomyRecord', () => {
  it('builds the registered funnel, packs, answers and verdicts', () => {
    const record = buildReadLossAnatomyRecord(validFixture());
    expect(record.schema).toBe(LME_READ_LOSS_SCHEMA);
    expect(record.metric).toBe(LME_READ_LOSS_METRIC);
    expect(record.funnel).toEqual({
      extracted: 193,
      admitted: 193,
      candidates: 49,
      hits: 49,
      rendered: 49,
      lostAdmission: 0,
      lostCandidacy: 144,
      lostRank: 0,
      lostBudget: 0,
    });
    expect(record.packs).toEqual({
      tasks: 22,
      nonEmpty: 15,
      empty: 7,
      selectorGold: 5,
      selectorMiss: 6,
      goldReadNoBridge: 1,
    });
    expect(record.answers).toEqual({ inNotes: 5, inPack: 5, lostByRendering: 0 });
    expect(record.checks).toEqual({ packsReproduced: 22, tasks: 22 });
    expect(record.verdicts).toEqual(BASE_VERDICTS);
    expect(record.outcome).toBe('candidacy-bound');
    expect(record.cost).toEqual({ calls: 0, cny: 0 });
    expect(record.reason).toContain('candidacy-bound');
    expect(record.reason).toContain('144 of 193');
    expect(record.limitations).toEqual(LME_READ_LOSS_LIMITATIONS);
  });

  it('marks the outcome rendering-bound when the budget drops a candidate', () => {
    const fixture = validateReadLossFixture(
      mutated((fixture) => {
        fixture.rows[0]!['hits'] = 5;
        fixture.rows[0]!['candidates'] = 5;
      }),
    );
    const record = buildReadLossAnatomyRecord(fixture);
    expect(record.funnel.lostBudget).toBe(1);
    expect(record.verdicts.renderingFaithful).toBe(false);
    expect(record.verdicts.candidacyDominates).toBe(true);
    expect(record.outcome).toBe('rendering-bound');
  });

  it('marks the outcome rendering-bound when the top-k cut drops a candidate', () => {
    const fixture = validateReadLossFixture(
      mutated((fixture) => {
        fixture.rows[0]!['candidates'] = 5;
      }),
    );
    const record = buildReadLossAnatomyRecord(fixture);
    expect(record.funnel.lostRank).toBe(1);
    expect(record.verdicts.renderingFaithful).toBe(false);
    expect(record.outcome).toBe('rendering-bound');
  });

  it('leaves the outcome unresolved when the admission gate withheld a note', () => {
    const fixture = validateReadLossFixture(
      mutated((fixture) => {
        fixture.rows[0]!['admitted'] = 8;
      }),
    );
    const record = buildReadLossAnatomyRecord(fixture);
    expect(record.funnel.lostAdmission).toBe(1);
    expect(record.verdicts.admissionSilent).toBe(false);
    expect(record.outcome).toBe('unresolved');
  });

  it('leaves the outcome unresolved when the funnel contradicts the header census', () => {
    const fixture = validateReadLossFixture(
      mutated((fixture) => {
        fixture.rows[0]!['notes'] = 6;
        fixture.rows[0]!['admitted'] = 6;
      }),
    );
    const record = buildReadLossAnatomyRecord(fixture);
    expect(record.funnel.extracted).toBe(190);
    expect(record.verdicts.funnelConsistent).toBe(false);
    expect(record.outcome).toBe('unresolved');
  });

  it('counts an empty pack on a non-gold session as a selector miss, never as a bridge failure', () => {
    const fixture = validateReadLossFixture(
      mutated((fixture) => {
        fixture.rows[21]!['selectorGold'] = false;
        fixture.rows[14]!['selectorGold'] = false;
        fixture.rows[14]!['rendered'] = 0;
        fixture.rows[14]!['hits'] = 0;
        fixture.rows[14]!['candidates'] = 0;
        fixture.rows[14]!['answerInNotes'] = false;
        fixture.rows[14]!['answerInPack'] = false;
      }),
    );
    const record = buildReadLossAnatomyRecord(fixture);
    expect(record.packs.empty).toBe(8);
    expect(record.packs.selectorMiss).toBe(8);
    expect(record.packs.goldReadNoBridge).toBe(0);
  });

  it('counts an answer token held by notes but absent from the pack as lost by rendering', () => {
    const fixture = validateReadLossFixture(
      mutated((fixture) => {
        fixture.rows[0]!['answerInPack'] = false;
      }),
    );
    const record = buildReadLossAnatomyRecord(fixture);
    expect(record.answers).toEqual({ inNotes: 5, inPack: 4, lostByRendering: 1 });
  });

  it('refuses an inconsistent fixture at build time', () => {
    expect(() => buildReadLossAnatomyRecord({ schema: 'wrong' })).toThrow();
  });
});

describe('checkReadLossAnatomyRecord', () => {
  it('accepts a record rebuilt from its fixture', () => {
    expect(checkReadLossAnatomyRecord(buildReadLossAnatomyRecord(validFixture()), validFixture())).toBe(true);
  });

  it('refuses a record that drifted by one field', () => {
    const record = structuredClone(buildReadLossAnatomyRecord(validFixture())) as unknown as Record<string, unknown>;
    record['outcome'] = 'rendering-bound';
    expect(() => checkReadLossAnatomyRecord(record, validFixture())).toThrow(/drifted/);
  });

  it('refuses a metric edit as drift', () => {
    const record = buildReadLossAnatomyRecord(validFixture());
    expect(() => checkReadLossAnatomyRecord({ ...record, metric: 'x' }, validFixture())).toThrow(/drifted/);
  });
});

describe('readLossAnatomyLines', () => {
  it('prints the registered funnel, packs, answers and verdict', () => {
    const lines = readLossAnatomyLines(buildReadLossAnatomyRecord(validFixture()));
    expect(lines).toHaveLength(5);
    expect(lines[0]).toContain(LME_READ_LOSS_METRIC);
    expect(lines[1]).toContain('193 extracted');
    expect(lines[1]).toContain('candidacy 144');
    expect(lines[2]).toContain('7 empty');
    expect(lines[2]).toContain('6 selector miss');
    expect(lines[3]).toContain('in notes 5');
    expect(lines[4]).toContain('candidacy-bound');
  });
});
