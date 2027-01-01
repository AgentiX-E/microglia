import { describe, expect, it } from 'vitest';
import {
  LME_COMPREHENSION_ANATOMY_FIXTURE_SCHEMA,
  LME_COMPREHENSION_ANATOMY_METRIC,
  LME_COMPREHENSION_ANATOMY_SCHEMA,
  LME_COMPREHENSION_NEXT_LEVER,
  buildComprehensionAnatomyRecord,
  checkComprehensionAnatomyRecord,
  classifyAnatomyReply,
  comprehensionAnatomyLines,
  deriveComprehensionAnatomyFixture,
  normalizeAnatomyText,
  validateComprehensionAnatomyFixture,
  type ComprehensionAnatomyFixture,
  type ComprehensionAnatomyRow,
} from '../longmemeval-comprehension-anatomy.js';
import { contentTokens, tokenHash } from '../longmemeval-fact-coverage.js';
import { MEMORY_LANE_DISPATCH_SCHEMA } from '../memory-lane-dispatch.js';

const SOURCE = { path: 'eval/fixtures/longmemeval-comprehension-anatomy-r515.json', sha256: 'a'.repeat(64) };

function rowAt(index: number): ComprehensionAnatomyRow {
  const goldRank = index < 15 ? 1 : index === 15 ? 2 : index === 16 ? 3 : index === 17 ? 31 : 0;
  const bullets = 30 + index;
  return {
    id: `task-${index}`,
    type: index < 10 ? 'multi-session' : index < 17 ? 'temporal-reasoning' : 'single-session-user',
    packChars: 46011 + index * 100,
    bullets,
    goldRank,
    goldHead: goldRank === 1,
    answerTokens: 2,
    answerTokensPresent: 2,
    answerLiteral: index < 10,
    replyClass: index < 5 ? 'refusal' : 'answer',
    replicateCorrect: index >= 16,
  };
}

function rows(): ComprehensionAnatomyRow[] {
  const list: ComprehensionAnatomyRow[] = [];
  for (let index = 0; index < 19; index += 1) list.push(rowAt(index));
  return list;
}

function baseFixture(): ComprehensionAnatomyFixture {
  return {
    schema: LME_COMPREHENSION_ANATOMY_FIXTURE_SCHEMA,
    dataset: { name: 'LongMemEval-S', tasks: 500, releaseSha256: 'b'.repeat(64) },
    provenance: {
      releaseSha256: 'b'.repeat(64),
      locusPath: 'eval/fixtures/longmemeval-fact-locus.json',
      locusSha256: 'c'.repeat(64),
      treatmentPath: 'eval/results/poc-memory-lane-full-lme-window-budget48k-r500.json',
      treatmentSha256: 'd'.repeat(64),
      replicatePath: 'eval/results/poc-memory-lane-full-lme-window-budget48k-r512.json',
      replicateSha256: 'e'.repeat(64),
    },
    arms: {
      treatment: {
        arm: 'cortex-notes-window-stem-time-budget48k',
        record: 'eval/results/poc-memory-lane-full-lme-window-budget48k-r500.json',
        sha256: 'd'.repeat(64),
        tasks: 500,
        correct: 440,
        accuracyPp: 88,
      },
      replicate: {
        arm: 'cortex-notes-window-stem-time-budget48k',
        record: 'eval/results/poc-memory-lane-full-lme-window-budget48k-r512.json',
        sha256: 'e'.repeat(64),
        tasks: 500,
        correct: 439,
        accuracyPp: 87.8,
      },
    },
    population: { tasks: 500, misses: 60, comprehension: 19, coverage: 22, excluded: 19 },
    rows: rows(),
  };
}

function rawFixture(): Record<string, unknown> {
  return JSON.parse(JSON.stringify(baseFixture())) as Record<string, unknown>;
}

function rawRows(fixture: Record<string, unknown>): Record<string, unknown>[] {
  return fixture['rows'] as Record<string, unknown>[];
}

type LaneItem = { id: string; rendered: string; correct: boolean; reply: string };

function laneRecord(
  arm: string,
  items: readonly LaneItem[],
  correct: number,
): Record<string, unknown> {
  return {
    schema: MEMORY_LANE_DISPATCH_SCHEMA,
    lane: 'longmemeval-s',
    arm,
    totals: { tasks: items.length, correct },
    items: items.map((item) => ({
      id: item.id,
      pack: { rendered: item.rendered },
      correct: item.correct,
      answer: { reply: item.reply },
    })),
  };
}

const LOCUS = {
  dataset: { name: 'LongMemEval-S', tasks: 4, releaseSha256: 'b'.repeat(64) },
  tasks: [
    {
      id: 't1',
      type: 'multi-session',
      answerSessions: ['a1'],
      abstention: false,
      tokens: [{ hash: tokenHash('gold'), numeric: false, sessions: ['a1'] }],
    },
    {
      id: 't2',
      type: 'multi-session',
      answerSessions: ['a2'],
      abstention: false,
      tokens: [{ hash: tokenHash('missing'), numeric: false, sessions: ['a2'] }],
    },
    { id: 't3', type: 'single-session-user', answerSessions: ['a3'], abstention: true, tokens: [] },
    {
      id: 't4',
      type: 'multi-session',
      answerSessions: ['a4'],
      abstention: false,
      tokens: [{ hash: tokenHash('gold'), numeric: false, sessions: ['a4'] }],
    },
  ],
};

const PACK1 = '- [2023/01/01 (Sun) 10:00] (a1) user: gold twenty\n- [2023/01/02 (Mon) 10:00] (b1) user: other';
const PACK2 = '- [2023/01/01 (Sun) 10:00] (a2) user: gold only';
const PACK3 = '- [2023/01/01 (Sun) 10:00] (a3) user: nothing';
const PACK4 = '- [2023/01/01 (Sun) 10:00] (a4) user: gold';

const FULL = [
  { question_id: 't1', answer: 'twenty' },
  { question_id: 't2', answer: 42 },
  { question_id: 't3', answer: 'nothing' },
  { question_id: 't4', answer: 'gold' },
];

const PROVENANCE = {
  releaseSha256: 'b'.repeat(64),
  locusPath: 'eval/fixtures/longmemeval-fact-locus.json',
  locusSha256: 'c'.repeat(64),
  treatmentPath: 'eval/results/poc-memory-lane-full-lme-window-budget48k-r500.json',
  treatmentSha256: 'd'.repeat(64),
  replicatePath: 'eval/results/poc-memory-lane-full-lme-window-budget48k-r512.json',
  replicateSha256: 'e'.repeat(64),
};

describe('validateComprehensionAnatomyFixture', () => {
  it('accepts a well-formed fixture and preserves every row field', () => {
    const fixture = validateComprehensionAnatomyFixture(rawFixture());
    expect(fixture.rows).toHaveLength(19);
    expect(fixture.schema).toBe(LME_COMPREHENSION_ANATOMY_FIXTURE_SCHEMA);
    expect(fixture.arms.treatment.accuracyPp).toBe(88);
    expect(fixture.population.comprehension).toBe(19);
    expect(fixture.rows[0]?.replyClass).toBe('refusal');
    expect(fixture.rows[18]?.goldHead).toBe(false);
  });

  it('rejects malformed datasets and provenances', () => {
    expect(() => validateComprehensionAnatomyFixture(null)).toThrow('anatomy fixture must be an object');
    const badSchema = rawFixture();
    badSchema['schema'] = 'other/1';
    expect(() => validateComprehensionAnatomyFixture(badSchema)).toThrow('anatomy fixture schema must be');
    const badDataset = rawFixture();
    badDataset['dataset'] = null;
    expect(() => validateComprehensionAnatomyFixture(badDataset)).toThrow('dataset must be an object');
    const emptyName = rawFixture();
    (emptyName['dataset'] as Record<string, unknown>)['name'] = '';
    expect(() => validateComprehensionAnatomyFixture(emptyName)).toThrow('dataset.name must be a non-empty string');
    const zeroTasks = rawFixture();
    (zeroTasks['dataset'] as Record<string, unknown>)['tasks'] = 0;
    expect(() => validateComprehensionAnatomyFixture(zeroTasks)).toThrow('dataset.tasks must be at least 1');
    const badRelease = rawFixture();
    (badRelease['dataset'] as Record<string, unknown>)['releaseSha256'] = 7;
    expect(() => validateComprehensionAnatomyFixture(badRelease)).toThrow(
      'dataset.releaseSha256 must be a non-empty string',
    );
    for (const field of [
      'releaseSha256',
      'locusPath',
      'locusSha256',
      'treatmentPath',
      'treatmentSha256',
      'replicatePath',
      'replicateSha256',
    ]) {
      const broken = rawFixture();
      (broken['provenance'] as Record<string, unknown>)[field] = 7;
      expect(() => validateComprehensionAnatomyFixture(broken)).toThrow(
        `provenance.${field} must be a non-empty string`,
      );
    }
  });

  it('rejects malformed arms and population arithmetic', () => {
    const noArms = rawFixture();
    noArms['arms'] = null;
    expect(() => validateComprehensionAnatomyFixture(noArms)).toThrow('arms must be an object');
    const emptyArm = rawFixture();
    (emptyArm['arms'] as Record<string, unknown>)['treatment'] = {
      ...((emptyArm['arms'] as Record<string, unknown>)['treatment'] as Record<string, unknown>),
      arm: '',
    };
    expect(() => validateComprehensionAnatomyFixture(emptyArm)).toThrow('arms.treatment.arm must be a non-empty string');
    const zeroArmTasks = rawFixture();
    (zeroArmTasks['arms'] as Record<string, unknown>)['replicate'] = {
      ...((zeroArmTasks['arms'] as Record<string, unknown>)['replicate'] as Record<string, unknown>),
      tasks: 0,
    };
    expect(() => validateComprehensionAnatomyFixture(zeroArmTasks)).toThrow(
      'arms.replicate.tasks must be at least 1',
    );
    const tooCorrect = rawFixture();
    (tooCorrect['arms'] as Record<string, unknown>)['treatment'] = {
      ...((tooCorrect['arms'] as Record<string, unknown>)['treatment'] as Record<string, unknown>),
      correct: 501,
    };
    expect(() => validateComprehensionAnatomyFixture(tooCorrect)).toThrow(
      'arms.treatment.correct cannot exceed tasks',
    );
    const badAccuracy = rawFixture();
    (badAccuracy['arms'] as Record<string, unknown>)['treatment'] = {
      ...((badAccuracy['arms'] as Record<string, unknown>)['treatment'] as Record<string, unknown>),
      accuracyPp: -1,
    };
    expect(() => validateComprehensionAnatomyFixture(badAccuracy)).toThrow(
      'arms.treatment.accuracyPp must be a non-negative number',
    );
    const noPopulation = rawFixture();
    noPopulation['population'] = null;
    expect(() => validateComprehensionAnatomyFixture(noPopulation)).toThrow('population must be an object');
    const badMisses = rawFixture();
    (badMisses['population'] as Record<string, unknown>)['misses'] = -1;
    expect(() => validateComprehensionAnatomyFixture(badMisses)).toThrow(
      'population.misses must be a non-negative integer',
    );
    const mismatched = rawFixture();
    (mismatched['population'] as Record<string, unknown>)['tasks'] = 499;
    expect(() => validateComprehensionAnatomyFixture(mismatched)).toThrow(
      'population.tasks must match dataset.tasks',
    );
    const tooManyMisses = rawFixture();
    (tooManyMisses['population'] as Record<string, unknown>)['misses'] = 501;
    expect(() => validateComprehensionAnatomyFixture(tooManyMisses)).toThrow(
      'population.misses cannot exceed tasks',
    );
    const badSum = rawFixture();
    (badSum['population'] as Record<string, unknown>)['excluded'] = 18;
    expect(() => validateComprehensionAnatomyFixture(badSum)).toThrow('population classes must sum to misses');
    const noRows = rawFixture();
    noRows['rows'] = null;
    expect(() => validateComprehensionAnatomyFixture(noRows)).toThrow('rows must carry one row per comprehension miss');
    const shortRows = rawFixture();
    (shortRows['rows'] as unknown[]).pop();
    expect(() => validateComprehensionAnatomyFixture(shortRows)).toThrow(
      'rows must carry one row per comprehension miss',
    );
  });

  it('rejects every malformed row field with a named error', () => {
    const mutationCases: readonly [string, (row: Record<string, unknown>) => void, string][] = [
      ['id', (row) => (row['id'] = ''), 'rows[0].id must be a non-empty string'],
      ['type', (row) => (row['type'] = ''), 'rows[0].type must be a non-empty string'],
      ['packChars', (row) => (row['packChars'] = 0), 'rows[0].packChars must be at least 1'],
      ['bullets', (row) => (row['bullets'] = 0), 'rows[0].bullets must be at least 1'],
      ['goldRank', (row) => (row['goldRank'] = 31), 'rows[0].goldRank cannot exceed bullets'],
      ['goldHead', (row) => (row['goldHead'] = false), 'rows[0].goldHead must equal goldRank === 1'],
      ['answerTokens', (row) => (row['answerTokens'] = 0), 'rows[0].answerTokens must be at least 1'],
      [
        'answerTokensPresent',
        (row) => (row['answerTokensPresent'] = 3),
        'rows[0].answerTokensPresent cannot exceed answerTokens',
      ],
      ['answerLiteral', (row) => (row['answerLiteral'] = 'yes'), 'rows[0].answerLiteral must be a boolean'],
      ['replyClass', (row) => (row['replyClass'] = 'maybe'), 'rows[0].replyClass is unknown: maybe'],
      [
        'replicateCorrect',
        (row) => (row['replicateCorrect'] = 1),
        'rows[0].replicateCorrect must be a boolean',
      ],
    ];
    for (const [, mutate, message] of mutationCases) {
      const broken = rawFixture();
      mutate(rawRows(broken)[0] as Record<string, unknown>);
      expect(() => validateComprehensionAnatomyFixture(broken)).toThrow(message);
    }
    const notObject = rawFixture();
    (notObject['rows'] as unknown[])[0] = null;
    expect(() => validateComprehensionAnatomyFixture(notObject)).toThrow('rows[0] must be an object');
  });
});

describe('classifyAnatomyReply and normalizeAnatomyText', () => {
  it('separates refusals from answer attempts across punctuation variants', () => {
    expect(classifyAnatomyReply('The notes don’t specify where.')).toBe('refusal');
    expect(classifyAnatomyReply('They do **not** state the total.')).toBe('refusal');
    expect(classifyAnatomyReply('I don’t have that information in the notes.')).toBe('refusal');
    expect(classifyAnatomyReply('There is no mention of it.')).toBe('refusal');
    expect(classifyAnatomyReply('The total is unknown.')).toBe('refusal');
    expect(classifyAnatomyReply('It is not recorded anywhere.')).toBe('refusal');
    expect(classifyAnatomyReply('You went to Target.')).toBe('answer');
    expect(classifyAnatomyReply('')).toBe('answer');
  });

  it('normalises accents, case and whitespace for the literal answer test', () => {
    expect(normalizeAnatomyText('  Café   Au\tLait  ')).toBe('cafe au lait');
  });
});

describe('buildComprehensionAnatomyRecord', () => {
  it('rebuilds every aggregate, gate and verdict flag from a reader-ceiling fixture', () => {
    const record = buildComprehensionAnatomyRecord(baseFixture(), SOURCE);
    expect(record.schema).toBe(LME_COMPREHENSION_ANATOMY_SCHEMA);
    expect(record.metric).toBe(LME_COMPREHENSION_ANATOMY_METRIC);
    expect(record.packs.minChars).toBe(46011);
    expect(record.packs.maxChars).toBe(47811);
    expect(record.packs.medianChars).toBe(46911);
    expect(record.packs.meanChars).toBe(46911);
    expect(record.packs.minBullets).toBe(30);
    expect(record.packs.maxBullets).toBe(48);
    expect(record.packs.medianBullets).toBe(39);
    expect(record.placement).toEqual({
      goldAtHead: 15,
      goldAtHeadSharePp: 78.95,
      goldTopTwo: 16,
      goldTail: 1,
      goldMissing: 1,
    });
    expect(record.answer).toEqual({
      literal: 10,
      literalSharePp: 52.63,
      tokensComplete: 19,
      tokenTotal: 38,
      tokenPresent: 38,
    });
    expect(record.behaviour).toEqual({
      refusal: 5,
      refusalSharePp: 26.32,
      replicateMiss: 16,
      replicateResolved: 3,
    });
    expect(record.types).toEqual({
      'multi-session': 10,
      'temporal-reasoning': 7,
      'single-session-user': 2,
    });
    expect(record.verdict.headDominant).toBe(true);
    expect(record.verdict.packsLong).toBe(true);
    expect(record.verdict.tokensComplete).toBe(true);
    expect(record.verdict.literalRare).toBe(true);
    expect(record.verdict.refusalMaterial).toBe(true);
    expect(record.verdict.replicateStable).toBe(true);
    expect(record.verdict.readerCeiling).toBe(true);
    expect(record.verdict.nextLever).toBe(LME_COMPREHENSION_NEXT_LEVER);
    expect(record.verdict.dispatchRecommended).toBe(false);
    expect(record.verdict.reason).toContain('readerCeiling true');
    expect(record.cost).toEqual({ calls: 0, cny: 0 });
    expect(record.limitations).toHaveLength(6);
  });

  it('flips each gate independently and closes the reader ceiling when any gate fails', () => {
    type GateKey =
      | 'headDominant'
      | 'packsLong'
      | 'tokensComplete'
      | 'literalRare'
      | 'refusalMaterial'
      | 'replicateStable';
    const cases: readonly [string, (list: ComprehensionAnatomyRow[]) => void, GateKey][] = [
      ['head', (list) => {
        for (const index of [13, 14]) {
          const row = list[index]!;
          list[index] = { ...row, goldRank: 5, goldHead: false };
        }
      }, 'headDominant'],
      ['packs', (list) => {
        list[0] = { ...list[0]!, packChars: 31999 };
      }, 'packsLong'],
      ['tokens', (list) => {
        list[0] = { ...list[0]!, answerTokensPresent: 1 };
      }, 'tokensComplete'],
      ['literal', (list) => {
        for (const index of [10, 11]) list[index] = { ...list[index]!, answerLiteral: true };
      }, 'literalRare'],
      ['refusal', (list) => {
        for (const index of [0, 1]) list[index] = { ...list[index]!, replyClass: 'answer' };
      }, 'refusalMaterial'],
      ['replicate', (list) => {
        for (const index of [0, 1, 2, 3, 4]) list[index] = { ...list[index]!, replicateCorrect: true };
      }, 'replicateStable'],
    ];
    for (const [, mutate, key] of cases) {
      const fixture = baseFixture();
      mutate(fixture.rows as ComprehensionAnatomyRow[]);
      const record = buildComprehensionAnatomyRecord(fixture, SOURCE);
      expect(record.verdict[key]).toBe(false);
      expect(record.verdict.readerCeiling).toBe(false);
    }
  });

  it('takes the even-length median when the row count is even', () => {
    const fixture = baseFixture();
    fixture.rows[0] = { ...fixture.rows[0]!, packChars: 100, bullets: 10 };
    fixture.rows[1] = { ...fixture.rows[1]!, packChars: 300, bullets: 20 };
    const record = buildComprehensionAnatomyRecord(
      { ...fixture, population: { ...fixture.population, comprehension: 2 }, rows: fixture.rows.slice(0, 2) },
      SOURCE,
    );
    expect(record.packs.medianChars).toBe(200);
    expect(record.packs.medianBullets).toBe(15);
  });
});

describe('deriveComprehensionAnatomyFixture', () => {
  it('derives the comprehension rows and the miss-class population from the records', () => {
    const treatment = laneRecord(
      'treatment-arm',
      [
        { id: 't1', rendered: PACK1, correct: false, reply: 'The answer is twenty.' },
        { id: 't2', rendered: PACK2, correct: false, reply: "The notes don't specify." },
        { id: 't3', rendered: PACK3, correct: false, reply: 'Nothing.' },
        { id: 't4', rendered: PACK4, correct: true, reply: 'gold' },
      ],
      1,
    );
    const replicate = laneRecord(
      'treatment-arm',
      [
        { id: 't1', rendered: PACK1, correct: false, reply: 'Twenty.' },
        { id: 't2', rendered: PACK2, correct: false, reply: 'No.' },
        { id: 't3', rendered: PACK3, correct: false, reply: 'Nothing.' },
        { id: 't4', rendered: PACK4, correct: true, reply: 'gold' },
      ],
      1,
    );
    const fixture = deriveComprehensionAnatomyFixture(treatment, replicate, LOCUS, FULL, PROVENANCE);
    expect(fixture.population).toEqual({ tasks: 4, misses: 3, comprehension: 1, coverage: 1, excluded: 1 });
    expect(fixture.dataset).toEqual(LOCUS.dataset);
    expect(fixture.arms.treatment.accuracyPp).toBe(25);
    expect(fixture.arms.treatment.correct).toBe(1);
    expect(fixture.arms.replicate.tasks).toBe(4);
    expect(fixture.rows).toHaveLength(1);
    const row = fixture.rows[0]!;
    expect(row.id).toBe('t1');
    expect(row.type).toBe('multi-session');
    expect(row.packChars).toBe(PACK1.length);
    expect(row.bullets).toBe(2);
    expect(row.goldRank).toBe(1);
    expect(row.goldHead).toBe(true);
    expect(row.answerTokens).toBe(contentTokens('twenty').length);
    expect(row.answerTokensPresent).toBe(contentTokens('twenty').length);
    expect(row.answerLiteral).toBe(true);
    expect(row.replyClass).toBe('answer');
    expect(row.replicateCorrect).toBe(false);
  });

  it('rejects malformed locus and full fixtures', () => {
    const treatment = laneRecord('arm', [{ id: 't1', rendered: PACK1, correct: false, reply: 'x' }], 0);
    expect(() => deriveComprehensionAnatomyFixture(treatment, treatment, null, FULL, PROVENANCE)).toThrow(
      'locus fixture must be an object',
    );
    expect(() =>
      deriveComprehensionAnatomyFixture(
        treatment,
        treatment,
        { dataset: LOCUS.dataset, tasks: [] },
        FULL,
        PROVENANCE,
      ),
    ).toThrow('locus fixture carries no tasks');
    expect(() =>
      deriveComprehensionAnatomyFixture(
        treatment,
        treatment,
        { dataset: { ...LOCUS.dataset, tasks: 2 }, tasks: [LOCUS.tasks[0]] },
        FULL,
        PROVENANCE,
      ),
    ).toThrow('locus fixture dataset.tasks must match its task list');
    expect(() => deriveComprehensionAnatomyFixture(treatment, treatment, LOCUS, null, PROVENANCE)).toThrow(
      'full fixture must be a non-empty array of tasks',
    );
    expect(() => deriveComprehensionAnatomyFixture(treatment, treatment, LOCUS, [], PROVENANCE)).toThrow(
      'full fixture must be a non-empty array of tasks',
    );
    expect(() =>
      deriveComprehensionAnatomyFixture(treatment, treatment, LOCUS, [null], PROVENANCE),
    ).toThrow('full fixture[0] must be an object');
    expect(() =>
      deriveComprehensionAnatomyFixture(
        treatment,
        treatment,
        LOCUS,
        [{ question_id: '', answer: 'x' }],
        PROVENANCE,
      ),
    ).toThrow('full fixture[0].question_id must be a non-empty string');
    expect(() =>
      deriveComprehensionAnatomyFixture(
        treatment,
        treatment,
        LOCUS,
        [{ question_id: 't1', answer: true }],
        PROVENANCE,
      ),
    ).toThrow('full fixture[0].answer must be a non-empty string');
  });

  it('rejects malformed lane records and missing task coverage', () => {
    const fourItems: LaneItem[] = LOCUS.tasks.map((task) => ({
      id: task.id,
      rendered: PACK1,
      correct: false,
      reply: 'x',
    }));
    const base = laneRecord('a', fourItems, 0);
    expect(() => deriveComprehensionAnatomyFixture(null, base, LOCUS, FULL, PROVENANCE)).toThrow(
      'treatment record must be an object',
    );
    expect(() =>
      deriveComprehensionAnatomyFixture({ ...base, schema: 'x' }, base, LOCUS, FULL, PROVENANCE),
    ).toThrow(`treatment record is not a ${MEMORY_LANE_DISPATCH_SCHEMA} record`);
    expect(() =>
      deriveComprehensionAnatomyFixture({ ...base, lane: 'other' }, base, LOCUS, FULL, PROVENANCE),
    ).toThrow('treatment record is not the longmemeval-s lane');
    expect(() =>
      deriveComprehensionAnatomyFixture({ ...base, arm: '' }, base, LOCUS, FULL, PROVENANCE),
    ).toThrow('treatment record.arm must be a non-empty string');
    expect(() =>
      deriveComprehensionAnatomyFixture({ ...base, totals: null }, base, LOCUS, FULL, PROVENANCE),
    ).toThrow('treatment record.totals must be an object');
    expect(() =>
      deriveComprehensionAnatomyFixture(
        { ...base, totals: { tasks: '4', correct: 0 } },
        base,
        LOCUS,
        FULL,
        PROVENANCE,
      ),
    ).toThrow('treatment record.totals.tasks must be a non-negative integer');
    expect(() =>
      deriveComprehensionAnatomyFixture(
        { ...base, totals: { tasks: 5, correct: 0 } },
        base,
        LOCUS,
        FULL,
        PROVENANCE,
      ),
    ).toThrow('treatment record.totals.tasks must match the locus task count');
    expect(() =>
      deriveComprehensionAnatomyFixture(
        { ...base, totals: { tasks: 4, correct: 5 } },
        base,
        LOCUS,
        FULL,
        PROVENANCE,
      ),
    ).toThrow('treatment record.totals.correct cannot exceed tasks');
    expect(() =>
      deriveComprehensionAnatomyFixture({ ...base, items: null }, base, LOCUS, FULL, PROVENANCE),
    ).toThrow('treatment record must carry one item per locus task');
    expect(() =>
      deriveComprehensionAnatomyFixture(
        { ...base, items: (base['items'] as unknown[]).slice(1) },
        base,
        LOCUS,
        FULL,
        PROVENANCE,
      ),
    ).toThrow('treatment record must carry one item per locus task');
    expect(() =>
      deriveComprehensionAnatomyFixture(
        base,
        {
          ...base,
          items: [{ ...(base['items'] as Record<string, unknown>[])[0], id: 'zz' }, ...(base['items'] as unknown[]).slice(1)],
        },
        LOCUS,
        FULL,
        PROVENANCE,
      ),
    ).toThrow('records have no item for task t1');
    expect(() =>
      deriveComprehensionAnatomyFixture(base, base, LOCUS, [{ question_id: 'other', answer: 'x' }], PROVENANCE),
    ).toThrow('full fixture has no task t1');
  });

  it('rejects every malformed lane item shape', () => {
    const fourItems: LaneItem[] = LOCUS.tasks.map((task) => ({
      id: task.id,
      rendered: PACK1,
      correct: false,
      reply: 'x',
    }));
    const good = laneRecord('a', fourItems, 0) as {
      items: Record<string, unknown>[];
    } & Record<string, unknown>;
    const cases: readonly [string, (item: Record<string, unknown>) => void, string][] = [
      ['id', (item) => (item['id'] = ''), 'treatment record.items[0].id must be a non-empty string'],
      ['pack', (item) => (item['pack'] = null), 'treatment record.items[0].pack must be an object'],
      [
        'rendered',
        (item) => (item['pack'] = { rendered: '' }),
        'treatment record.items[0].pack.rendered must be a non-empty string',
      ],
      ['correct', (item) => (item['correct'] = 'yes'), 'treatment record.items[0].correct must be a boolean'],
      ['answer', (item) => (item['answer'] = null), 'treatment record.items[0].answer must be an object'],
      [
        'reply',
        (item) => (item['answer'] = { reply: 7 }),
        'treatment record.items[0].answer.reply must be a string',
      ],
    ];
    for (const [, mutate, message] of cases) {
      const broken = JSON.parse(JSON.stringify(good)) as typeof good;
      mutate(broken.items[0] as Record<string, unknown>);
      expect(() =>
        deriveComprehensionAnatomyFixture(broken, good, LOCUS, FULL, PROVENANCE),
      ).toThrow(message);
    }
  });
});

describe('checkComprehensionAnatomyRecord and lines', () => {
  it('accepts a matching record and rejects schema, source and payload drift', () => {
    const fixture = baseFixture();
    const record = buildComprehensionAnatomyRecord(fixture, SOURCE);
    expect(() => checkComprehensionAnatomyRecord(record, fixture, SOURCE)).not.toThrow();
    expect(() =>
      checkComprehensionAnatomyRecord({ ...record, schema: 'other/1' }, fixture, SOURCE),
    ).toThrow('schema mismatch');
    expect(() =>
      checkComprehensionAnatomyRecord(record, fixture, { ...SOURCE, sha256: 'f'.repeat(64) }),
    ).toThrow('source sha256 mismatch');
    expect(() =>
      checkComprehensionAnatomyRecord(
        { ...record, verdict: { ...record.verdict, readerCeiling: false } },
        fixture,
        SOURCE,
      ),
    ).toThrow('record drifted from inputs');
  });

  it('renders the stdout reading with every ledger section', () => {
    const record = buildComprehensionAnatomyRecord(baseFixture(), SOURCE);
    const lines = comprehensionAnatomyLines(record);
    expect(lines[0]).toContain(LME_COMPREHENSION_ANATOMY_METRIC);
    expect(lines[1]).toContain('treatment cortex-notes-window-stem-time-budget48k 88 pp (440/500)');
    expect(lines[2]).toBe('population: 500 tasks, 60 misses — comprehension 19, coverage 22, excluded 19');
    expect(lines[3]).toBe('packs: chars 46011..47811 (mean 46911, median 46911), bullets 30..48 (median 39)');
    expect(lines[4]).toBe(
      'placement: gold at head 15 (78.95%), top two 16, tail 1, missing 1',
    );
    expect(lines[5]).toBe('answer: literal 10 (52.63%), token-complete 19/19, tokens 38/38');
    expect(lines[6]).toBe('replies: refusal 5 (26.32%), replicate misses 16/19 (resolved 3)');
    expect(lines[7]).toBe('types: multi-session 10, temporal-reasoning 7, single-session-user 2');
    expect(lines[8]).toContain('verdict: readerCeiling true');
    expect(lines[8]).toContain('nextLever reader-reasoning');
    expect(lines[9]).toBe('cost: CNY 0, 0 calls');
  });
});
