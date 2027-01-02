import { describe, expect, it } from 'vitest';
import {
  LME_RWA_ANATOMY_CLAIM_GATE,
  LME_RWA_ANATOMY_FIXTURE_REL,
  LME_RWA_ANATOMY_METRIC,
  LME_RWA_ANATOMY_NET_GATE,
  LME_RWA_ANATOMY_SCHEMA,
  buildRewriteAnatomyRecord,
  checkRewriteAnatomyRecord,
  contentTokenSet,
  coverageClassOf,
  deriveRewriteAnatomyFixture,
  hitsOf,
  lossClassOf,
  rewriteAnatomyLines,
  validateRewriteAnatomyFixture,
  type AnatomyFixture,
  type AnatomyProvenance,
  type AnatomyRow,
} from '../longmemeval-rewrite-anatomy.js';

const PROVENANCE: AnatomyProvenance = {
  releaseSha256: 'a'.repeat(64),
  r526Path: 'eval/results/poc-longmemeval-rewrite-arm-r526.json',
  r526Sha256: 'b'.repeat(64),
  r500Path: 'eval/results/poc-memory-lane-full-lme-window-budget48k-r500.json',
  r500Sha256: 'c'.repeat(64),
  locusPath: 'eval/fixtures/longmemeval-fact-locus.json',
  locusSha256: 'd'.repeat(64),
};
const SOURCE = { path: LME_RWA_ANATOMY_FIXTURE_REL, sha256: 'e'.repeat(64) };

function row(overrides: Partial<AnatomyRow> = {}): AnatomyRow {
  const answerTokens = overrides.answerTokens ?? 3;
  return {
    id: 't',
    questionType: 'single-session-user',
    baseCorrect: true,
    treatCorrect: false,
    goldSelected: true,
    answerTokens,
    rawChars: 100,
    rawHits: answerTokens,
    packChars: 50,
    packHits: 0,
    basePackChars: 200,
    baseHits: answerTokens,
    verbatimChars: 90,
    verbatimHits: answerTokens,
    verbatimPromptChars: 120,
    assistantHits: 0,
    userHits: 0,
    ...overrides,
  };
}

function fixtureOf(rows: readonly AnatomyRow[]): AnatomyFixture {
  return {
    schema: 'microglia.longmemeval-rewrite-anatomy-fixture/1',
    dataset: { name: 'longmemeval-s-released', tasks: rows.length, releaseSha256: 'a'.repeat(64) },
    provenance: PROVENANCE,
    rows,
  };
}

describe('the rewrite anatomy token helpers', () => {
  it('builds a content-token set and counts answer-token hits without double counting', () => {
    const tokens = contentTokenSet('The cat sat on the mat');
    expect(tokens.has('cat')).toBe(true);
    expect(hitsOf(['cat', 'cat', 'mat', 'dog'], tokens)).toBe(3);
    expect(hitsOf([], tokens)).toBe(0);
  });

  it('assigns every paired-loss shape exactly one class and returns null off the loss split', () => {
    expect(lossClassOf(row({ baseCorrect: false }))).toBeNull();
    expect(lossClassOf(row({ treatCorrect: true }))).toBeNull();
    expect(lossClassOf(row({ goldSelected: false }))).toBe('selection-miss');
    expect(lossClassOf(row({ rawHits: 0 }))).toBe('no-raw-token');
    expect(lossClassOf(row({ rawHits: 2, packHits: 0 }))).toBe('write-dropped');
    expect(lossClassOf(row({ rawHits: 2, packHits: 2 }))).toBe('reader-miss');
  });

  it('classifies pack coverage with full, partial and none including empty answers', () => {
    expect(coverageClassOf(row({ answerTokens: 0 }), 0)).toBe('none');
    expect(coverageClassOf(row(), 0)).toBe('none');
    expect(coverageClassOf(row({ answerTokens: 4 }), 2)).toBe('partial');
    expect(coverageClassOf(row({ answerTokens: 4 }), 4)).toBe('full');
    expect(coverageClassOf(row({ answerTokens: 4 }), 5)).toBe('full');
  });
});

describe('deriving the anatomy fixture', () => {
  type TaskSpec = {
    readonly id: string;
    readonly answer: string;
    readonly question?: string;
    readonly sessions: readonly { readonly id: string; readonly turns: readonly { readonly role: 'user' | 'assistant'; readonly content: string }[] }[];
  };

  function releaseRow(spec: TaskSpec): Record<string, unknown> {
    return {
      question_id: spec.id,
      question_type: 'single-session-user',
      question: spec.question ?? 'What did I get?',
      answer: spec.answer,
      question_date: '2023/06/01 (Thu) 10:00',
      answer_session_ids: [spec.sessions[0]!.id],
      haystack_dates: spec.sessions.map((_, index) => `2023/05/${String(index + 1).padStart(2, '0')} (Mon) 10:00`),
      haystack_session_ids: spec.sessions.map((session) => session.id),
      haystack_sessions: spec.sessions.map((session) =>
        session.turns.map((turn) => ({ role: turn.role, content: turn.content })),
      ),
    };
  }

  function docsOf(taskSpecs: readonly TaskSpec[], overrides: {
    readonly selected?: Readonly<Record<string, readonly number[]>>;
    readonly r526Correct?: Readonly<Record<string, boolean>>;
    readonly baseCorrect?: Readonly<Record<string, boolean>>;
    readonly r526Pack?: Readonly<Record<string, string>>;
    readonly basePack?: Readonly<Record<string, string>>;
    readonly answerSessions?: Readonly<Record<string, readonly string[]>>;
  } = {}): {
    readonly r526: unknown;
    readonly r500: unknown;
    readonly locus: unknown;
    readonly full: unknown;
  } {
    const selectedFor = (spec: TaskSpec): readonly number[] =>
      overrides.selected?.[spec.id] ?? spec.sessions.map((_, index) => index);
    return {
      full: taskSpecs.map(releaseRow),
      locus: {
        schema: 'microglia.longmemeval-fact-locus/1',
        tasks: taskSpecs.map((spec) => ({
          id: spec.id,
          type: 'single-session-user',
          answerSessions: overrides.answerSessions?.[spec.id] ?? [spec.sessions[0]!.id],
          tokens: [],
          abstention: false,
          tokensCount: 0,
        })),
      },
      r526: {
        items: taskSpecs.map((spec) => ({
          id: spec.id,
          questionType: 'single-session-user',
          selected: selectedFor(spec),
          pack: { rendered: overrides.r526Pack?.[spec.id] ?? '', ids: [] },
          correct: overrides.r526Correct?.[spec.id] ?? false,
        })),
      },
      r500: {
        items: taskSpecs.map((spec) => ({
          id: spec.id,
          pack: { rendered: overrides.basePack?.[spec.id] ?? 'blue bicycle', ids: [] },
          correct: overrides.baseCorrect?.[spec.id] ?? true,
        })),
      },
    };
  }

  const SPECS: readonly TaskSpec[] = [
    {
      id: 'write-dropped',
      answer: 'blue bicycle',
      question: 'Which bicycle did I get?',
      sessions: [
        {
          id: 's_wd_0',
          turns: [
            { role: 'user', content: 'I went shopping yesterday' },
            { role: 'assistant', content: 'You bought a blue bicycle' },
          ],
        },
        { id: 's_wd_1', turns: [{ role: 'user', content: 'nothing else' }] },
      ],
    },
    {
      id: 'selection-miss',
      answer: 'red kite',
      sessions: [
        { id: 's_sm_0', turns: [{ role: 'user', content: 'I like parks' }] },
        { id: 's_sm_1', turns: [{ role: 'user', content: 'nothing else' }] },
        { id: 's_sm_2', turns: [{ role: 'user', content: 'I flew a red kite' }] },
      ],
    },
    {
      id: 'gain',
      answer: 'green hat',
      sessions: [
        { id: 's_g_0', turns: [{ role: 'user', content: 'I bought a green hat' }] },
        { id: 's_g_1', turns: [{ role: 'assistant', content: 'ok' }] },
      ],
    },
  ];

  it('derives every row from the committed shapes with a real offline verbatim pack', async () => {
    const docs = docsOf(SPECS, {
      selected: { 'selection-miss': [0, 1] },
      r526Correct: { 'write-dropped': false, 'selection-miss': false, gain: true },
      baseCorrect: { 'write-dropped': true, 'selection-miss': true, gain: false },
      answerSessions: { 'selection-miss': ['s_sm_2'] },
    });
    const fixture = await deriveRewriteAnatomyFixture(
      docs.r526,
      docs.r500,
      docs.locus,
      docs.full,
      PROVENANCE,
    );
    expect(fixture.schema).toBe('microglia.longmemeval-rewrite-anatomy-fixture/1');
    expect(fixture.dataset).toEqual({
      name: 'longmemeval-s-released',
      tasks: 3,
      releaseSha256: PROVENANCE.releaseSha256,
    });
    expect(fixture.provenance).toEqual(PROVENANCE);
    const writeDropped = fixture.rows[0]!;
    expect(writeDropped).toMatchObject({
      id: 'write-dropped',
      baseCorrect: true,
      treatCorrect: false,
      goldSelected: true,
      rawHits: 2,
      packHits: 0,
      baseHits: 2,
      assistantHits: 2,
      userHits: 0,
    });
    expect(writeDropped.packChars).toBe(0);
    expect(writeDropped.verbatimChars).toBeGreaterThan(0);
    expect(writeDropped.verbatimPromptChars).toBeGreaterThan(0);
    const selectionMiss = fixture.rows[1]!;
    expect(selectionMiss.goldSelected).toBe(false);
    const gain = fixture.rows[2]!;
    expect(gain.treatCorrect).toBe(true);
    expect(gain.baseCorrect).toBe(false);
    // The derived fixture round-trips through the validator.
    expect(validateRewriteAnatomyFixture(JSON.parse(JSON.stringify(fixture)))).toEqual(fixture);
  });

  it('serves every row from an empty selected list as an empty verbatim pack', async () => {
    const docs = docsOf(SPECS, { selected: { 'write-dropped': [], 'selection-miss': [], gain: [] } });
    const fixture = await deriveRewriteAnatomyFixture(docs.r526, docs.r500, docs.locus, docs.full, PROVENANCE);
    for (const entry of fixture.rows) {
      expect(entry.goldSelected).toBe(false);
      expect(entry.verbatimChars).toBe(0);
      expect(entry.verbatimHits).toBe(0);
      expect(entry.rawHits).toBe(0);
    }
  });

  it('refuses malformed R526 and R500 records with a field name', async () => {
    const docs = docsOf(SPECS);
    const prov = PROVENANCE;
    const deriveWith = async (r526: unknown, r500: unknown = docs.r500) =>
      deriveRewriteAnatomyFixture(r526, r500, docs.locus, docs.full, prov);
    await expect(deriveWith(null)).rejects.toThrow('R526 record must be an object');
    await expect(deriveWith({})).rejects.toThrow('R526 record items must be an array');
    await expect(deriveWith({ items: [1] })).rejects.toThrow('R526 item must be an object');
    await expect(deriveWith({ items: [{ id: '' }] })).rejects.toThrow('R526 item id must be a non-empty string');
    const good = (docs.r526 as { items: Record<string, unknown>[] }).items[0]!;
    await expect(deriveWith({ items: [good, { ...good }] })).rejects.toThrow('R526 record repeats task');
    await expect(deriveWith({ items: [{ ...good, questionType: '' }] })).rejects.toThrow(
      'R526 item write-dropped questionType must be a non-empty string',
    );
    await expect(deriveWith({ items: [{ ...good, selected: 'x' }] })).rejects.toThrow(
      'R526 item write-dropped selected must be an array',
    );
    await expect(deriveWith({ items: [{ ...good, selected: [1.5] }] })).rejects.toThrow(
      'R526 item write-dropped selected session must be a non-negative integer',
    );
    await expect(deriveWith({ items: [{ ...good, pack: null }] })).rejects.toThrow(
      'R526 item write-dropped pack must be an object',
    );
    await expect(deriveWith({ items: [{ ...good, pack: { rendered: 1 } }] })).rejects.toThrow(
      'R526 item write-dropped pack rendered must be a string',
    );
    await expect(deriveWith({ items: [{ ...good, correct: 'yes' }] })).rejects.toThrow(
      'R526 item write-dropped correct must be a boolean',
    );

    const good500 = (docs.r500 as { items: Record<string, unknown>[] }).items[0]!;
    await expect(deriveWith(docs.r526, null)).rejects.toThrow('R500 record must be an object');
    await expect(deriveWith(docs.r526, {})).rejects.toThrow('R500 record items must be an array');
    await expect(deriveWith(docs.r526, { items: [1] })).rejects.toThrow('R500 item must be an object');
    await expect(deriveWith(docs.r526, { items: [{ id: '' }] })).rejects.toThrow('R500 item id must be a non-empty string');
    await expect(deriveWith(docs.r526, { items: [{ ...good500 }, { ...good500 }] })).rejects.toThrow(
      'R500 record repeats task',
    );
    await expect(deriveWith(docs.r526, { items: [{ ...good500, pack: { rendered: 2 } }] })).rejects.toThrow(
      'R500 item write-dropped pack rendered must be a string',
    );
    await expect(deriveWith(docs.r526, { items: [{ ...good500, correct: 1 }] })).rejects.toThrow(
      'R500 item write-dropped correct must be a boolean',
    );
    await expect(deriveWith(docs.r526, { items: [{ ...good500, pack: 'x' }] })).rejects.toThrow(
      'R500 item write-dropped pack must be an object',
    );
  });

  it('refuses mismatched populations, missing items and out-of-range selections', async () => {
    const docs = docsOf(SPECS);
    const r526Items = (docs.r526 as { items: Record<string, unknown>[] }).items;
    const r500Items = (docs.r500 as { items: Record<string, unknown>[] }).items;
    await expect(
      deriveRewriteAnatomyFixture({ items: r526Items.slice(0, 2) }, docs.r500, docs.locus, docs.full, PROVENANCE),
    ).rejects.toThrow('R526 has 2 tasks but R500 has 3');
    await expect(
      deriveRewriteAnatomyFixture(
        docs.r526,
        { items: [{ ...r500Items[0]!, id: 'other' }, r500Items[1]!, r500Items[2]!] },
        docs.locus,
        docs.full,
        PROVENANCE,
      ),
    ).rejects.toThrow('R500 record has no item for task write-dropped');
    await expect(
      deriveRewriteAnatomyFixture(docs.r526, docs.r500, docs.locus, docs.full.slice(0, 2), PROVENANCE),
    ).rejects.toThrow('released fixture has no selector task for gain');
    await expect(
      deriveRewriteAnatomyFixture(
        { items: [{ ...r526Items[0]!, selected: [9] }, r526Items[1]!, r526Items[2]!] },
        docs.r500,
        docs.locus,
        docs.full,
        PROVENANCE,
      ),
    ).rejects.toThrow('R526 item write-dropped selects session 9 outside the fixture');
  });
});

describe('validating the anatomy fixture', () => {
  const base = fixtureOf([row()]);

  it('accepts a complete fixture and refuses a wrong schema or dataset', () => {
    expect(validateRewriteAnatomyFixture(base).rows).toHaveLength(1);
    expect(() => validateRewriteAnatomyFixture(null)).toThrow('rewrite anatomy fixture must be an object');
    expect(() => validateRewriteAnatomyFixture({ ...base, schema: 'other/1' })).toThrow('anatomy fixture schema must be');
    expect(() =>
      validateRewriteAnatomyFixture({ ...base, dataset: { ...base.dataset, name: 'other' } }),
    ).toThrow('anatomy fixture dataset must be longmemeval-s-released');
    expect(() =>
      validateRewriteAnatomyFixture({ ...base, dataset: { ...base.dataset, tasks: -1 } }),
    ).toThrow('anatomy fixture dataset tasks must be a non-negative integer');
    expect(() =>
      validateRewriteAnatomyFixture({ ...base, dataset: { ...base.dataset, releaseSha256: '' } }),
    ).toThrow('anatomy fixture dataset releaseSha256 must be a non-empty string');
    expect(() => validateRewriteAnatomyFixture({ ...base, dataset: null })).toThrow(
      'anatomy fixture dataset must be an object',
    );
  });

  it('validates every provenance field', () => {
    const broken = (field: keyof AnatomyProvenance, value: unknown) => ({
      ...base,
      provenance: { ...base.provenance, [field]: value },
    });
    for (const field of Object.keys(PROVENANCE) as (keyof AnatomyProvenance)[]) {
      expect(() => validateRewriteAnatomyFixture(broken(field, ''))).toThrow(`provenance ${field}`);
    }
    expect(() => validateRewriteAnatomyFixture({ ...base, provenance: 'x' })).toThrow(
      'anatomy fixture provenance must be an object',
    );
  });

  it('validates rows, counts, duplicates and hit bounds', () => {
    expect(() => validateRewriteAnatomyFixture({ ...base, rows: 'x' })).toThrow(
      'anatomy fixture rows must be an array',
    );
    expect(() => validateRewriteAnatomyFixture({ ...base, rows: [] })).toThrow(
      'anatomy fixture rows must carry one row per task',
    );
    expect(() => validateRewriteAnatomyFixture({ ...base, rows: [1] })).toThrow(
      'anatomy row 0 must be an object',
    );
    expect(() => validateRewriteAnatomyFixture({ ...base, rows: [{ ...row(), id: '' }] })).toThrow(
      'anatomy row 0 id must be a non-empty string',
    );
    expect(() => validateRewriteAnatomyFixture({ ...base, rows: [{ ...row(), questionType: '' }] })).toThrow(
      'anatomy row t questionType must be a non-empty string',
    );
    for (const field of [
      'answerTokens',
      'rawChars',
      'rawHits',
      'packChars',
      'packHits',
      'basePackChars',
      'baseHits',
      'verbatimChars',
      'verbatimHits',
      'verbatimPromptChars',
      'assistantHits',
      'userHits',
    ] as const) {
      expect(() => validateRewriteAnatomyFixture({ ...base, rows: [{ ...row(), [field]: -1 }] })).toThrow(
        `anatomy row t ${field} must be a non-negative integer`,
      );
    }
    expect(() => validateRewriteAnatomyFixture({ ...base, rows: [{ ...row(), baseCorrect: 1 }] })).toThrow(
      'anatomy row t baseCorrect must be a boolean',
    );
    expect(() => validateRewriteAnatomyFixture({ ...base, rows: [{ ...row(), treatCorrect: 1 }] })).toThrow(
      'anatomy row t treatCorrect must be a boolean',
    );
    expect(() => validateRewriteAnatomyFixture({ ...base, rows: [{ ...row(), goldSelected: 1 }] })).toThrow(
      'anatomy row t goldSelected must be a boolean',
    );
    for (const field of ['rawHits', 'packHits', 'baseHits', 'verbatimHits', 'assistantHits', 'userHits'] as const) {
      expect(() =>
        validateRewriteAnatomyFixture({ ...base, rows: [{ ...row({ answerTokens: 1 }), [field]: 2 }] }),
      ).toThrow(`anatomy row t ${field} exceeds answerTokens`);
    }
    const duplicated = fixtureOf([row({ id: 'dup' }), row({ id: 'dup' })]);
    expect(() => validateRewriteAnatomyFixture(duplicated)).toThrow('anatomy row dup repeats');
  });
});

describe('building the rewrite anatomy record', () => {
  function rowsForFunnel(): AnatomyRow[] {
    return [
      row({ id: 'l-sm', goldSelected: false, packHits: 0, assistantHits: 1, userHits: 1, packChars: 10 }),
      row({ id: 'l-nr', rawHits: 0, packHits: 0, assistantHits: 0, userHits: 0, questionType: 'temporal-reasoning' }),
      row({ id: 'l-wd-a', rawHits: 3, packHits: 0, assistantHits: 2, userHits: 0, packChars: 30 }),
      row({ id: 'l-wd-u', rawHits: 3, packHits: 0, assistantHits: 0, userHits: 2, packChars: 20 }),
      row({ id: 'l-wd-b', rawHits: 3, packHits: 0, assistantHits: 2, userHits: 1, packChars: 15 }),
      row({ id: 'l-rm', rawHits: 3, packHits: 2, assistantHits: 0, userHits: 0, packChars: 40 }),
      row({ id: 'g-1', baseCorrect: false, treatCorrect: true, goldSelected: true }),
      row({ id: 'b-1', baseCorrect: true, treatCorrect: true, goldSelected: true, verbatimHits: 1 }),
      row({ id: 'x-1', baseCorrect: false, treatCorrect: false, goldSelected: true, assistantHits: 1 }),
      row({ id: 'x-2', baseCorrect: false, treatCorrect: false, goldSelected: false, answerTokens: 0, rawHits: 0, baseHits: 0, verbatimHits: 0, packHits: 0 }),
    ];
  }

  it('builds the population, loss funnel, role split, compression, ceiling, shadow and price lines', () => {
    const record = buildRewriteAnatomyRecord(fixtureOf(rowsForFunnel()), SOURCE);
    expect(record.schema).toBe(LME_RWA_ANATOMY_SCHEMA);
    expect(record.metric).toBe(LME_RWA_ANATOMY_METRIC);
    expect(record.source).toEqual(SOURCE);
    expect(record.population).toEqual({
      tasks: 10,
      baseCorrect: 7,
      treatCorrect: 2,
      gains: 1,
      losses: 6,
      both: 1,
      neither: 2,
    });
    expect(record.losses).toMatchObject({
      total: 6,
      selectionMiss: 1,
      writeDropped: 3,
      noRawToken: 1,
      readerMiss: 1,
      goldSelected: 5,
      assistantOnly: 1,
      userOnly: 1,
      bothRoles: 1,
      noRole: 2,
    });
    expect(record.losses.types).toEqual({ 'single-session-user': 5, 'temporal-reasoning': 1 });
    expect(record.ceiling).toEqual({
      branchOracle: 8,
      unfixable: 2,
      unfixableBaseCorrect: 1,
      unfixableBaseWrong: 1,
    });
    expect(record.assistant).toEqual({
      wrongSelected: 6,
      withAssistantEvidence: 3,
      withAnyEvidence: 5,
      bestCaseCorrect: 5,
      claimGateCorrect: LME_RWA_ANATOMY_CLAIM_GATE,
      gapToGate: LME_RWA_ANATOMY_CLAIM_GATE - 5,
    });
    expect(record.gates.lossFunnelComplete).toBe(true);
    expect(record.gates.ceilingConsistent).toBe(true);
    expect(record.gates.verbatimQualifies).toBe(false);
    expect(record.outcome).toBe('retire-both');
    expect(record.cost).toEqual({ calls: 0, cny: 0 });
    expect(record.shadow.coverage.base).toEqual({ full: 9, partial: 0, none: 1 });
    expect(record.shadow.netFull).toBe(-1);
    expect(record.shadow.onBaseCorrect).toEqual({ better: 0, equal: 6, worse: 1, fullBase: 7, fullVerb: 6 });
    expect(record.shadow.price.calls).toBe(30);
    expect(record.shadow.price.cny).toBeGreaterThan(0);
    const lines = rewriteAnatomyLines(record);
    expect(lines).toContain('outcome: retire-both');
    expect(lines.some((line) => line.startsWith('losses: selection-miss 1, write-dropped 3, no-raw-token 1, reader-miss 1'))).toBe(true);
    expect(lines.some((line) => line.startsWith('coverage: baseline full 9 partial 0 none 1'))).toBe(true);
    expect(lines.some((line) => line.startsWith('price: 30 calls'))).toBe(true);
  });

  it('dispatches verbatim when its net-full and size gates pass', () => {
    const rows = Array.from({ length: 9 }, (_, index) =>
      row({
        id: `v-${String(index)}`,
        treatCorrect: false,
        baseCorrect: true,
        baseHits: 0,
        verbatimHits: 3,
        verbatimChars: 50,
        basePackChars: 200,
      }),
    );
    const record = buildRewriteAnatomyRecord(fixtureOf(rows), SOURCE);
    expect(record.shadow.netFull).toBe(LME_RWA_ANATOMY_NET_GATE + 1);
    expect(record.gates).toMatchObject({
      verbatimNetFullOk: true,
      verbatimCharsOk: true,
      verbatimQualifies: true,
    });
    expect(record.outcome).toBe('dispatch-verbatim');
  });

  it('fails the verbatim gate when the pack is larger than the baseline', () => {
    const rows = Array.from({ length: 9 }, (_, index) =>
      row({
        id: `v-${String(index)}`,
        baseHits: 0,
        verbatimHits: 3,
        verbatimChars: 500,
        basePackChars: 200,
      }),
    );
    const record = buildRewriteAnatomyRecord(fixtureOf(rows), SOURCE);
    expect(record.gates).toMatchObject({ verbatimNetFullOk: true, verbatimCharsOk: false, verbatimQualifies: false });
    expect(record.outcome).toBe('retire-both');
  });

  it('dispatches assistant extraction when only its ceiling reaches the claim gate', () => {
    const rows: AnatomyRow[] = [];
    for (let index = 0; index < 440; index += 1) {
      rows.push(row({ id: `ok-${String(index)}`, baseCorrect: true, treatCorrect: true }));
    }
    for (let index = 0; index < 8; index += 1) {
      rows.push(
        row({
          id: `a-${String(index)}`,
          baseCorrect: true,
          treatCorrect: false,
          goldSelected: true,
          assistantHits: 1,
        }),
      );
    }
    for (let index = 0; index < 2; index += 1) {
      rows.push(row({ id: `bad-${String(index)}`, baseCorrect: false, treatCorrect: false, goldSelected: true }));
    }
    const record = buildRewriteAnatomyRecord(fixtureOf(rows), SOURCE);
    expect(record.shadow.netFull).toBe(0);
    expect(record.assistant.bestCaseCorrect).toBe(LME_RWA_ANATOMY_CLAIM_GATE);
    expect(record.gates.assistantCeilingOk).toBe(true);
    expect(record.gates.assistantQualifies).toBe(true);
    expect(record.outcome).toBe('dispatch-assistant-extraction');
  });

  it('handles empty and single-row fixtures without dividing by zero', () => {
    const empty = buildRewriteAnatomyRecord(fixtureOf([]), SOURCE);
    expect(empty.population.tasks).toBe(0);
    expect(empty.compression.packSharePct).toBe(0);
    expect(rewriteAnatomyLines(empty).length).toBeGreaterThan(8);
  });
});

describe('checking the anatomy record', () => {
  const fixture = fixtureOf([row()]);
  const record = buildRewriteAnatomyRecord(fixture, SOURCE);

  it('accepts an identical rebuild and refuses schema, source or content drift', () => {
    expect(() => checkRewriteAnatomyRecord(record, fixture, SOURCE)).not.toThrow();
    expect(() =>
      checkRewriteAnatomyRecord({ ...record, schema: 'other/1' as typeof record.schema }, fixture, SOURCE),
    ).toThrow('schema mismatch');
    expect(() => checkRewriteAnatomyRecord(record, fixture, { ...SOURCE, path: 'other.json' })).toThrow('source mismatch');
    expect(() => checkRewriteAnatomyRecord(record, fixture, { ...SOURCE, sha256: 'f'.repeat(64) })).toThrow(
      'source mismatch',
    );
    expect(() => checkRewriteAnatomyRecord({ ...record, outcome: 'retire-both' as const }, fixture, SOURCE)).not.toThrow();
    expect(() => checkRewriteAnatomyRecord({ ...record, cost: { calls: 1 as unknown as 0, cny: 0 } }, fixture, SOURCE)).toThrow(
      'record drifted from inputs',
    );
  });
});
