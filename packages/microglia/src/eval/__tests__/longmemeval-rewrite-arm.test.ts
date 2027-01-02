import { createServer, type AddressInfo } from 'node:http';
import { describe, expect, it } from 'vitest';
import {
  LME_RWA_ARM,
  LME_RWA_BASELINE_ARM,
  LME_RWA_BASELINE_CALLS,
  LME_RWA_BASELINE_CNY,
  LME_RWA_BASELINE_RECORD,
  LME_RWA_CNY,
  LME_RWA_K,
  LME_RWA_METRIC,
  LME_RWA_RECORD,
  LME_RWA_SCHEMA,
  buildRewriteArmRecord,
  idfOrderOf,
  notesPackOf,
  pairOf,
  replayRewriteArmRecord,
  rewriteArmLines,
  runRewriteArm,
  sessionStatementsOf,
  topSessionsOf,
  verdictOf,
  type RewriteArmGates,
  type RewriteArmPair,
  type RewriteArmRawItem,
  type RewriteArmSpec,
} from '../longmemeval-rewrite-arm.js';
import { longMemEvalTasks } from '../memory-lane-adapters.js';
import { LlmClient } from '../model-client.js';
import type { DispatchTurnInput } from '../memory-lane-dispatch.js';
import type { RewriteTask } from '../longmemeval-rewrite-selector.js';

type RowOptions = { readonly questionType?: string; readonly sessions?: number };

/** A synthetic released row: session 0 states the answer, session 1 and 2 share no answer token. */
function row(id: string, options: RowOptions = {}): Record<string, unknown> {
  const count = options.sessions ?? 3;
  const sessionIds = Array.from({ length: count }, (_, index) => `s_${id}_${String(index)}`);
  return {
    question_id: id,
    question_type: options.questionType ?? 'single-session-user',
    question: 'What pet did the user adopt?',
    answer: 'a cat',
    question_date: '2023/06/01 (Thu) 10:00',
    answer_session_ids: [sessionIds[0]!],
    haystack_dates: sessionIds.map((_, index) => `2023/05/${String(index + 1).padStart(2, '0')} (Mon) 10:00`),
    haystack_session_ids: sessionIds,
    haystack_sessions: sessionIds.map((_, index) => [
      { role: 'user', content: index === 0 ? 'I adopted a cat today' : `nothing here ${String(index)}` },
      { role: 'assistant', content: index === 0 ? 'congrats on the cat' : 'ok' },
    ]),
  };
}

type Corpus = {
  readonly ids: readonly string[];
  readonly full: readonly Record<string, unknown>[];
  readonly locus: { readonly tasks: readonly Record<string, unknown>[] };
  readonly r514: { readonly rows: readonly Record<string, unknown>[] };
  readonly outcomes: Readonly<Record<string, boolean>>;
};

type CorpusOptions = {
  readonly questionTypes?: Readonly<Record<string, string>>;
  readonly miss?: readonly string[];
  readonly recovered?: readonly string[];
  readonly wrong?: readonly string[];
  readonly tokAt?: Readonly<Record<string, number>>;
  readonly ansAt?: Readonly<Record<string, number>>;
};

function corpus(ids: readonly string[], options: CorpusOptions = {}): Corpus {
  const full = ids.map((id) => row(id, { questionType: options.questionTypes?.[id] }));
  const tasks = ids.map((id) => {
    const tokIndex = options.tokAt?.[id];
    const ansIndex = options.ansAt?.[id] ?? 0;
    return {
      id,
      answerSessions: [`s_${id}_${String(ansIndex)}`],
      tokens: tokIndex === undefined ? [] : [{ hash: 'h'.repeat(64), numeric: false, sessions: [`s_${id}_${String(tokIndex)}`] }],
    };
  });
  const rows = ids.map((id) => ({
    id,
    missClass: (options.miss ?? []).includes(id) ? 'truncated' : null,
    recovered: (options.recovered ?? []).includes(id),
  }));
  const outcomes: Record<string, boolean> = {};
  for (const id of ids) outcomes[id] = !(options.wrong ?? []).includes(id);
  return { ids, full, locus: { tasks }, r514: { rows }, outcomes };
}

function specOf(
  source: Corpus,
  overrides: {
    readonly ceiling?: { readonly calls: number; readonly cny: number };
    readonly outcomes?: Readonly<Record<string, boolean>>;
    readonly correct?: number;
    readonly r514Text?: string;
  } = {},
): RewriteArmSpec {
  const outcomes = overrides.outcomes ?? source.outcomes;
  const correct = overrides.correct ?? Object.values(outcomes).filter(Boolean).length;
  return {
    model: 'deepseek-flash',
    ceiling: overrides.ceiling ?? { calls: 3000, cny: 9 },
    fixtureText: JSON.stringify(source.full),
    locusText: JSON.stringify(source.locus),
    r514Text: overrides.r514Text ?? JSON.stringify(source.r514),
    baseline: {
      arm: LME_RWA_BASELINE_ARM,
      record: LME_RWA_BASELINE_RECORD,
      sha256: 'b'.repeat(64),
      correct,
      cny: LME_RWA_BASELINE_CNY,
      calls: LME_RWA_BASELINE_CALLS,
      outcomes,
    },
  };
}

const NOTES = ['2023-05-01: The user adopted a pet cat.', '2023-05-02: The user cat prefers pet food.'] as const;

function turn(reply: string, band: 'peak' | 'off_peak' = 'off_peak'): DispatchTurnInput {
  return { reply, usage: { promptTokens: 120, cachedTokens: 0, completionTokens: 30 }, band, calls: 1 };
}

function rawOf(
  id: string,
  options: {
    readonly rewrite?: string;
    readonly extraction?: readonly string[];
    readonly answer?: string;
    readonly judge?: string | null;
    readonly band?: 'peak' | 'off_peak';
  } = {},
): RewriteArmRawItem {
  const band = options.band ?? 'off_peak';
  const extraction = (options.extraction ?? NOTES).map((reply) => turn(reply, band));
  return {
    id,
    rewrite: turn(options.rewrite ?? 'cat', band),
    extraction,
    answer: turn(options.answer ?? 'a cat', band),
    ...(options.judge === null ? {} : { judge: turn(options.judge ?? 'yes', band) }),
  };
}

const twos = (count: number): string[] => Array.from({ length: count }, (_, index) => `t${String(index).padStart(2, '0')}`);

describe('the ranking helpers', () => {
  it('orders sessions by idf-weighted coverage of the question and rewrite terms', () => {
    const task: RewriteTask = {
      id: 't',
      question: 'what pet',
      questionDate: '2023/06/01',
      questionTokens: ['cat'],
      sessions: [
        { id: 'a', index: 0, text: 'cat' },
        { id: 'b', index: 1, text: 'widget' },
        { id: 'c', index: 2, text: 'cat widget' },
      ],
      ansIndices: [0],
      tokIndices: [],
    };
    expect(idfOrderOf(task, ['widget'])).toEqual([2, 0, 1]);
    expect(topSessionsOf(task, ['widget'], 2)).toEqual([2, 0]);
  });

  it('renders the session statements of one released task with dates resolved', () => {
    const [task] = longMemEvalTasks([row('a')]);
    const statements = sessionStatementsOf(task!);
    expect(statements).toHaveLength(3);
    expect(statements[0]).toContain('adopted a cat');
    expect(statements[0]).toContain('(s_a_0)');
  });
});

describe('the notes pack', () => {
  it('stores one note item per extracted line and renders them with the claimed read side', async () => {
    const [task] = longMemEvalTasks([row('a')]);
    const { pack, notes } = await notesPackOf(
      task!,
      [0, 1],
      [['2023-05-01: The user adopted a pet cat.'], ['2023-05-02: pet food for the cat']],
    );
    expect(notes).toBe(2);
    expect(pack.rendered).toContain('2023-05-01: The user adopted a pet cat.');
    expect(pack.rendered).toContain('2023-05-02: pet food for the cat');
  });

  it('refuses a selection whose note groups do not line up', async () => {
    const [task] = longMemEvalTasks([row('a')]);
    await expect(notesPackOf(task!, [0, 1], [[]])).rejects.toThrow('selected sessions for 1 note groups');
  });
});

describe('the pair statistics', () => {
  it('counts gains, losses, both and neither against a staged baseline', () => {
    const pair = pairOf(
      [
        { id: 'a', correct: true },
        { id: 'b', correct: false },
        { id: 'c', correct: true },
        { id: 'd', correct: false },
      ],
      { a: false, b: true, c: true, d: false },
    );
    expect(pair).toMatchObject({ pairs: 4, gains: 1, losses: 1, both: 1, neither: 1, net: 0 });
  });

  it('refuses an item the baseline carries no outcome for', () => {
    expect(() => pairOf([{ id: 'a', correct: true }], {})).toThrow('no outcome for task a');
  });

  it('returns zero rates for an empty pair', () => {
    const pair = pairOf([], {});
    expect(pair).toMatchObject({ pairs: 0, deltaPp: 0, discordance: 0, mcnemarP: 1 });
  });
});

type VerdictInput = {
  readonly gates?: Partial<RewriteArmGates>;
  readonly pair?: Partial<RewriteArmPair>;
  readonly run?: { readonly stop: 'completed' | 'call-ceiling'; readonly items: number; readonly tasks: number; readonly parseFailures: number };
};

function verdictInput(options: VerdictInput = {}): {
  readonly gates: RewriteArmGates;
  readonly pair: RewriteArmPair;
  readonly run: { readonly stop: 'completed' | 'call-ceiling'; readonly items: number; readonly tasks: number; readonly parseFailures: number };
} {
  return {
    gates: {
      ceilingRespected: true,
      planComplete: true,
      judgeComplete: true,
      promptsHashed: true,
      bandOk: true,
      parseOk: true,
      baselineOk: true,
      deltaGateOk: true,
      mcnemarOk: true,
      ...options.gates,
    },
    pair: {
      from: 'baseline',
      to: 'treatment',
      pairs: 500,
      gains: 12,
      losses: 4,
      both: 400,
      neither: 84,
      net: 8,
      deltaPp: 1.6,
      discordance: 0.032,
      mcnemarP: 0.04,
      ciLowPp: 0.2,
      ciHighPp: 3,
      ...options.pair,
    },
    run: options.run ?? { stop: 'completed', items: 500, tasks: 500, parseFailures: 0 },
  };
}

describe('the registered verdict rule', () => {
  it('claims when every gate holds', () => {
    const { gates, pair, run } = verdictInput();
    const verdict = verdictOf(gates, pair, run);
    expect(verdict.outcome).toBe('claim');
    expect(verdict.claim).toBe(true);
    expect(verdict.reason).toContain('the rule claims the rewrite-selector arm');
  });

  it('names each failing gate when retiring', () => {
    const cases: readonly [Partial<RewriteArmGates>, string][] = [
      [{ baselineOk: false }, 'staged baseline does not match'],
      [{ bandOk: false }, 'not all off-peak'],
      [{ ceilingRespected: false }, 'bill exceeded a ceiling'],
      [{ deltaGateOk: false }, 'below the +1.5 pp gate'],
      [{ mcnemarOk: false }, 'is not below 0.05'],
    ];
    for (const [patch, text] of cases) {
      const { gates, pair, run } = verdictInput({ gates: patch });
      const verdict = verdictOf(gates, pair, run);
      expect(verdict.outcome).toBe('retire');
      expect(verdict.claim).toBe(false);
      expect(verdict.reason).toContain(text);
    }
  });

  it('calls an unfinished plan incomplete and an unparsed excess an answer allowance', () => {
    const unfinished = verdictInput({ gates: { planComplete: false }, run: { stop: 'call-ceiling', items: 3, tasks: 500, parseFailures: 0 } });
    const incomplete = verdictOf(unfinished.gates, unfinished.pair, unfinished.run);
    expect(incomplete.outcome).toBe('incomplete');
    expect(incomplete.reason).toContain('stop call-ceiling after 3 of 500 tasks');

    const noJudge = verdictInput({ gates: { judgeComplete: false } });
    expect(verdictOf(noJudge.gates, noJudge.pair, noJudge.run).outcome).toBe('incomplete');

    const allowance = verdictInput({ gates: { parseOk: false }, run: { stop: 'completed', items: 500, tasks: 500, parseFailures: 11 } });
    const allowanceVerdict = verdictOf(allowance.gates, allowance.pair, allowance.run);
    expect(allowanceVerdict.outcome).toBe('answer_allowance');
    expect(allowanceVerdict.reason).toContain('11 unparsed answers exceed the allowance of 10');
  });
});

describe('building the record from stored replies', () => {
  it('claims the arm when the treatment clears the staged board by the registered margin', async () => {
    const names = twos(15);
    const wrong = names.slice(0, 10);
    const questionTypes: Record<string, string> = {};
    for (const id of names.slice(0, 10)) questionTypes[id] = 'single-session-user';
    for (const id of names.slice(10, 12)) questionTypes[id] = 'multi-session';
    const source = corpus(names, {
      questionTypes,
      wrong,
      miss: ['t00', 't01'],
      recovered: ['t01'],
      tokAt: { t00: 1 },
    });
    const spec = specOf(source);
    const raws = names.map((id, index) =>
      rawOf(id, {
        judge: index >= 10 && index < 12 ? 'no' : 'yes',
        ...(index === 14 ? { extraction: ['NONE', 'NONE'] } : {}),
      }),
    );
    const record = await buildRewriteArmRecord(spec, raws, 'completed');
    expect(record.schema).toBe(LME_RWA_SCHEMA);
    expect(record.metric).toBe(LME_RWA_METRIC);
    expect(record.arm).toBe(LME_RWA_ARM);
    expect(record.baseline).toMatchObject({
      arm: LME_RWA_BASELINE_ARM,
      record: LME_RWA_BASELINE_RECORD,
      correct: 5,
      total: 15,
      cny: LME_RWA_BASELINE_CNY,
      calls: LME_RWA_BASELINE_CALLS,
    });
    expect(record.selection).toEqual({ k: LME_RWA_K, ansRecall: 15, tokRecall: 1, missCovered: 2, recoveredCovered: 1 });
    expect(record.pair).toMatchObject({ pairs: 15, gains: 10, losses: 2, both: 3, neither: 0, net: 8 });
    expect(record.pair.deltaPp).toBeCloseTo(53.3333, 4);
    expect(record.pair.mcnemarP).toBeLessThan(0.05);
    expect(record.gainsByType).toEqual({ 'single-session-user': 10 });
    expect(record.lossesByType).toEqual({ 'multi-session': 2 });
    expect(record.totals).toMatchObject({
      tasks: 15,
      calls: 75,
      rewriteCalls: 15,
      extractionCalls: 30,
      answerCalls: 15,
      judgeCalls: 15,
      parsed: 15,
      parseFailures: 0,
      judged: 15,
      correct: 13,
      emptyExtractions: 2,
    });
    expect(record.items[14]!.notes).toBe(0);
    expect(record.gates).toEqual({
      ceilingRespected: true,
      planComplete: true,
      judgeComplete: true,
      promptsHashed: true,
      bandOk: true,
      parseOk: true,
      baselineOk: true,
      deltaGateOk: true,
      mcnemarOk: true,
    });
    expect(record.verdict.outcome).toBe('claim');
    expect(record.verdict.claim).toBe(true);
    const lines = rewriteArmLines(record);
    expect(lines[0]).toContain(`arm=${LME_RWA_ARM} baseline=${LME_RWA_BASELINE_ARM}`);
    expect(lines[3]).toContain('selection k=2 ansRecall=15 tokRecall=1 missCovered=2 recoveredCovered=1');
    expect(lines[5]).toContain('correct=13');
    expect(lines[9]).toContain('verdict outcome=claim claim=true');
  }, 30_000);

  it('records an empty run as incomplete with zero rates', async () => {
    const source = corpus(twos(2), { wrong: ['t00'] });
    const record = await buildRewriteArmRecord(specOf(source), [], 'call-ceiling');
    expect(record.totals.tasks).toBe(0);
    expect(record.totals.calls).toBe(0);
    expect(record.totals.accuracy).toBe(0);
    expect(record.pair).toMatchObject({ pairs: 0, deltaPp: 0 });
    expect(record.gates.promptsHashed).toBe(false);
    expect(record.gates.judgeComplete).toBe(false);
    expect(record.gates.bandOk).toBe(false);
    expect(record.verdict.outcome).toBe('incomplete');
  }, 30_000);

  it('retires a peak-band dispatch and a bill over the ceiling', async () => {
    const source = corpus(twos(2), { wrong: ['t00'] });
    const peakRecord = await buildRewriteArmRecord(specOf(source), [rawOf('t00', { band: 'peak' }), rawOf('t01', { band: 'peak' })], 'completed');
    expect(peakRecord.totals.promptTokens).toBe(120 * 5 * 2);
    expect(peakRecord.gates.bandOk).toBe(false);
    expect(peakRecord.verdict.outcome).toBe('retire');
    expect(peakRecord.verdict.reason).toContain('not all off-peak');

    const names = twos(15);
    const claimSource = corpus(names, { wrong: names.slice(0, 10) });
    const raws = names.map((id, index) => rawOf(id, { judge: index >= 10 && index < 12 ? 'no' : 'yes' }));
    const overBill = await buildRewriteArmRecord(specOf(claimSource, { ceiling: { calls: 1, cny: 0.0001 } }), raws, 'completed');
    expect(overBill.gates.ceilingRespected).toBe(false);
    expect(overBill.verdict.outcome).toBe('retire');
    expect(overBill.verdict.reason).toContain('bill exceeded a ceiling');
  }, 30_000);

  it('retires when the delta misses the gate and the test misses significance', async () => {
    const source = corpus(twos(2), {});
    const record = await buildRewriteArmRecord(specOf(source), [rawOf('t00'), rawOf('t01')], 'completed');
    expect(record.pair.net).toBe(0);
    expect(record.verdict.outcome).toBe('retire');
    expect(record.verdict.reason).toContain('below the +1.5 pp gate');
    expect(record.verdict.reason).toContain('is not below 0.05');
    const lines = rewriteArmLines(record);
    expect(lines[8]).toContain('deltaGate=false');
    expect(lines[9]).toContain('verdict outcome=retire claim=false');
  }, 30_000);

  it('retires when the staged baseline disagrees with its committed count', async () => {
    const source = corpus(twos(2), {});
    const outcomes = { t00: true, t01: false };
    const spec = specOf(source, { outcomes, correct: 2 });
    const record = await buildRewriteArmRecord(spec, [rawOf('t00'), rawOf('t01')], 'completed');
    expect(record.gates.baselineOk).toBe(false);
    expect(record.verdict.outcome).toBe('retire');
    expect(record.verdict.reason).toContain('staged baseline does not match');
  }, 30_000);

  it('calls an excess of unparsed answers an answer allowance', async () => {
    const names = twos(11);
    const source = corpus(names, { wrong: names });
    const raws = names.map((id) => rawOf(id, { answer: '', judge: null }));
    const record = await buildRewriteArmRecord(specOf(source), raws, 'completed');
    expect(record.totals.parseFailures).toBe(11);
    expect(record.gates.parseOk).toBe(false);
    expect(record.gates.judgeComplete).toBe(true);
    expect(record.verdict.outcome).toBe('answer_allowance');
  }, 30_000);

  it('leaves an unanswered judge out of a parsed answer as an incomplete plan', async () => {
    const source = corpus(twos(1), {});
    const record = await buildRewriteArmRecord(specOf(source), [rawOf('t00', { judge: null })], 'completed');
    expect(record.gates.judgeComplete).toBe(false);
    expect(record.gates.planComplete).toBe(true);
    expect(record.verdict.outcome).toBe('incomplete');
  }, 30_000);

  it('counts a token-covered task whose answer session falls outside the top two', async () => {
    const source = corpus(['t00'], { miss: ['t00'], recovered: ['t00'], ansAt: { t00: 2 }, tokAt: { t00: 1 } });
    const record = await buildRewriteArmRecord(specOf(source), [rawOf('t00')], 'completed');
    expect(record.selection).toEqual({ k: LME_RWA_K, ansRecall: 0, tokRecall: 1, missCovered: 1, recoveredCovered: 1 });
  }, 30_000);

  it('rejects every malformed raw item shape', async () => {
    const source = corpus(twos(1), {});
    const spec = specOf(source);
    const cases: readonly [unknown, string][] = [
      [null, 'rewrite arm item must be an object'],
      [{}, 'must carry an id'],
      [{ ...rawOf('t00'), rewrite: { reply: 'x' } }, 'rewrite must be a turn'],
      [{ ...rawOf('t00'), extraction: 'x' }, 'extraction must be a turn array'],
      [{ ...rawOf('t00'), extraction: [{ reply: 'x' }] }, 'extraction must be a turn array'],
      [{ ...rawOf('t00'), answer: { reply: 'x' } }, 'answer must be a turn'],
      [{ ...rawOf('t00'), judge: { reply: 'x' } }, 'judge must be a turn when present'],
      [{ ...rawOf('t00'), rewrite: null }, 'rewrite must be a turn'],
      [{ ...rawOf('t00'), rewrite: { ...turn('x'), reply: 5 } }, 'rewrite must be a turn'],
      [{ ...rawOf('t00'), rewrite: { ...turn('x'), band: 'mid' } }, 'rewrite must be a turn'],
      [{ ...rawOf('t00'), rewrite: { ...turn('x'), calls: 0 } }, 'rewrite must be a turn'],
      [{ ...rawOf('t00'), rewrite: { ...turn('x'), calls: 1.5 } }, 'rewrite must be a turn'],
      [{ ...rawOf('t00'), rewrite: { ...turn('x'), usage: null } }, 'rewrite must be a turn'],
      [{ ...rawOf('t00'), rewrite: { ...turn('x'), usage: { ...turn('x').usage, promptTokens: 'x' } } }, 'rewrite must be a turn'],
      [{ ...rawOf('t00'), rewrite: { ...turn('x'), usage: { ...turn('x').usage, cachedTokens: 'x' } } }, 'rewrite must be a turn'],
      [{ ...rawOf('t00'), rewrite: { ...turn('x'), usage: { ...turn('x').usage, completionTokens: 'x' } } }, 'rewrite must be a turn'],
    ];
    for (const [item, text] of cases) {
      await expect(buildRewriteArmRecord(spec, [item as RewriteArmRawItem], 'completed')).rejects.toThrow(text);
    }
  }, 30_000);

  it('rejects repeated, unknown and misaligned items', async () => {
    const source = corpus(twos(2), {});
    const spec = specOf(source);
    await expect(buildRewriteArmRecord(spec, [rawOf('t00'), rawOf('t00')], 'completed')).rejects.toThrow('repeats');
    await expect(buildRewriteArmRecord(spec, [rawOf('zz')], 'completed')).rejects.toThrow('is not a released task');
    await expect(
      buildRewriteArmRecord(spec, [rawOf('t00', { extraction: ['only one'] })], 'completed'),
    ).rejects.toThrow('1 extraction replies for 2 selected sessions');
    await expect(
      buildRewriteArmRecord(spec, [rawOf('t00', { answer: '', judge: 'yes' })], 'completed'),
    ).rejects.toThrow('judge turn was recorded for an unparseable answer');
  }, 30_000);

  it('rejects a ledger that does not cover the task or is malformed', async () => {
    const source = corpus(twos(2), {});
    const spec = specOf(source);
    await expect(
      buildRewriteArmRecord(specOf(source, { r514Text: JSON.stringify({ rows: [{ id: 't01', missClass: null, recovered: false }] }) }), [rawOf('t00')], 'completed'),
    ).rejects.toThrow('R514 fixture has no row for task t00');
    const bad: readonly [unknown, string][] = [
      [{}, 'R514 fixture must carry a rows array'],
      [{ rows: [{ missClass: null, recovered: false }] }, 'R514 row must carry an id'],
      [{ rows: [{ id: 't00', missClass: 5, recovered: false }] }, 'missClass must be null or a string'],
      [{ rows: [{ id: 't00', missClass: null, recovered: 'yes' }] }, 'must carry a recovered flag'],
    ];
    for (const [doc, text] of bad) {
      await expect(
        buildRewriteArmRecord(specOf(source, { r514Text: JSON.stringify(doc) }), [rawOf('t00')], 'completed'),
      ).rejects.toThrow(text);
    }
  }, 30_000);
});

describe('replaying a stored record', () => {
  it('rebuilds the same bytes and flags a tampered reply or header', async () => {
    const source = corpus(twos(2), { wrong: ['t00'] });
    const spec = specOf(source);
    const record = await buildRewriteArmRecord(spec, [rawOf('t00'), rawOf('t01')], 'completed');
    expect(JSON.stringify(await replayRewriteArmRecord(record, spec))).toBe(JSON.stringify(record));

    const tamperedReply = JSON.parse(JSON.stringify(record)) as typeof record;
    (tamperedReply.items[0]!.rewrite as { reply: string }).reply = 'dog';
    const replayed = await replayRewriteArmRecord(tamperedReply, spec);
    expect(JSON.stringify(replayed)).not.toBe(JSON.stringify(tamperedReply));

    await expect(
      replayRewriteArmRecord({ ...record, schema: 'wrong' } as never, spec),
    ).rejects.toThrow('schema mismatch');
    await expect(
      replayRewriteArmRecord({ ...record, metric: 'wrong' } as never, spec),
    ).rejects.toThrow('metric mismatch');
  }, 30_000);
});

type ProviderReply = { readonly body: unknown };

function successBody(content: string): ProviderReply {
  return {
    body: {
      choices: [{ message: { content } }],
      usage: { prompt_tokens: 120, prompt_cache_hit_tokens: 0, completion_tokens: 30, total_tokens: 150 },
    },
  };
}

async function withProvider(
  content: string,
  run: (url: string, prompts: string[]) => Promise<void>,
  delayMs = 0,
): Promise<void> {
  const prompts: string[] = [];
  const server = createServer((req, res) => {
    let raw = '';
    req.on('data', (chunk: Buffer) => {
      raw += String(chunk);
    });
    req.on('end', () => {
      const body = JSON.parse(raw) as { messages: { content: string }[] };
      prompts.push(body.messages[0]?.content ?? '');
      setTimeout(() => {
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end(JSON.stringify(successBody(content).body));
      }, delayMs);
    });
  });
  await new Promise<void>((done) => {
    server.listen(0, '127.0.0.1', () => done());
  });
  const port = (server.address() as AddressInfo).port;
  try {
    await run(`http://127.0.0.1:${String(port)}/chat/completions`, prompts);
  } finally {
    await new Promise<void>((done) => {
      server.close(() => done());
    });
  }
}

const OFF_PEAK = new Date(Date.UTC(2027, 0, 1, 22, 0, 0));
const PEAK = new Date(Date.UTC(2027, 0, 1, 2, 0, 0));

function clientAt(url: string, overrides: Partial<ConstructorParameters<typeof LlmClient>[0]> = {}): LlmClient {
  return new LlmClient({
    apiKey: 'test-key',
    model: 'deepseek-flash',
    maxCalls: 3000,
    endpoint: url,
    now: () => OFF_PEAK,
    sleep: async () => undefined,
    random: () => 0,
    ...overrides,
  });
}

describe('the paid arm over a loopback provider', () => {
  it('runs five calls per task in fixture order, replays byte for byte and keeps both workers busy', async () => {
    const source = corpus(twos(3), { wrong: twos(3) });
    const spec = specOf(source);
    await withProvider('pet cat', async (url, prompts) => {
      const record = await runRewriteArm({
        spec,
        client: clientAt(url, { now: () => OFF_PEAK }),
        now: () => OFF_PEAK,
        concurrency: 3,
      });
      expect(prompts).toHaveLength(15);
      expect(record.stop).toBe('completed');
      expect(record.items.map((item) => item.id)).toEqual(twos(3));
      expect(record.totals).toMatchObject({ tasks: 3, calls: 15, rewriteCalls: 3, extractionCalls: 6, answerCalls: 3, judgeCalls: 3 });
      expect(record.items[0]!.terms).toEqual(['cat']);
      expect(record.items[0]!.selected).toEqual([0, 1]);
      expect(record.items[0]!.notes).toBe(2);
      expect(record.items[0]!.judgeVerdict).toBe('unparsed');
      expect(record.items[0]!.correct).toBe(false);
      expect(JSON.stringify(await replayRewriteArmRecord(record, spec))).toBe(JSON.stringify(record));
    });
  }, 30_000);

  it('bills each concurrent call from its own reply usage, not from a difference of the shared accumulator', async () => {
    // Three tasks in flight, every reply delayed past the next request: a snapshot difference
    // around one call sees the other workers' usage land while it waits and counts those tokens
    // again. The totals must equal the fifteen replies' own 120 prompt and 30 completion tokens.
    const source = corpus(twos(3), { wrong: twos(3) });
    const spec = specOf(source);
    await withProvider(
      'pet cat',
      async (url) => {
        const record = await runRewriteArm({
          spec,
          client: clientAt(url),
          now: () => OFF_PEAK,
          concurrency: 3,
        });
        expect(record.totals).toMatchObject({
          calls: 15,
          promptTokens: 15 * 120,
          cachedTokens: 0,
          completionTokens: 15 * 30,
        });
        for (const item of record.items) {
          for (const turn of [item.rewrite, ...item.extraction, item.answer, item.judge!]) {
            expect(turn.usage).toEqual({ promptTokens: 120, cachedTokens: 0, completionTokens: 30 });
          }
        }
        expect(record.gates.ceilingRespected).toBe(true);
      },
      20,
    );
  }, 30_000);

  it('marks a peak-band answer and an unparsed answer without a judge turn', async () => {
    const source = corpus(twos(1), {});
    const peakSpec = specOf(source);
    await withProvider('pet cat', async (url) => {
      const record = await runRewriteArm({
        spec: peakSpec,
        client: clientAt(url, { now: () => PEAK }),
        now: () => PEAK,
      });
      expect(record.items[0]!.answer.band).toBe('peak');
      expect(record.gates.bandOk).toBe(false);
    });
    const emptySpec = specOf(source);
    await withProvider('', async (url) => {
      const record = await runRewriteArm({
        spec: emptySpec,
        client: clientAt(url, { now: () => OFF_PEAK }),
        now: () => OFF_PEAK,
      });
      expect(record.stop).toBe('completed');
      expect(record.items[0]!.parsed).toBe(false);
      expect(record.items[0]!.judge).toBeUndefined();
      expect(record.totals.judgeCalls).toBe(0);
      expect(record.gates.judgeComplete).toBe(true);
      expect(JSON.stringify(await replayRewriteArmRecord(record, emptySpec))).toBe(JSON.stringify(record));
    });
  }, 30_000);

  it('stops at the call ceiling and at the cost ceiling before the next call', async () => {
    const source = corpus(twos(3), {});
    const callSpec = specOf(source, { ceiling: { calls: 3, cny: 9 } });
    await withProvider('pet cat', async (url, prompts) => {
      const record = await runRewriteArm({ spec: callSpec, client: clientAt(url), now: () => OFF_PEAK });
      expect(prompts).toHaveLength(3);
      expect(record.stop).toBe('call-ceiling');
      expect(record.items).toHaveLength(0);
      expect(record.verdict.outcome).toBe('incomplete');
    });
    const costSpec = specOf(source, { ceiling: { calls: 3000, cny: 0.000001 } });
    await withProvider('pet cat', async (url, prompts) => {
      const record = await runRewriteArm({ spec: costSpec, client: clientAt(url), now: () => OFF_PEAK });
      expect(prompts).toHaveLength(0);
      expect(record.stop).toBe('cost-ceiling');
    });
  }, 30_000);

  it('drops a task whose judge call the call ceiling refuses', async () => {
    const source = corpus(twos(1), {});
    const spec = specOf(source, { ceiling: { calls: 4, cny: 9 } });
    await withProvider('pet cat', async (url, prompts) => {
      const record = await runRewriteArm({ spec, client: clientAt(url), now: () => OFF_PEAK });
      expect(prompts).toHaveLength(4);
      expect(record.stop).toBe('call-ceiling');
      expect(record.items).toHaveLength(0);
      expect(record.verdict.outcome).toBe('incomplete');
    });
  }, 30_000);

  it('stops when the client own call cap refuses the next prompt and rejects bad concurrency', async () => {
    const source = corpus(twos(1), {});
    const spec = specOf(source);
    await withProvider('pet cat', async (url, prompts) => {
      const record = await runRewriteArm({
        spec,
        client: clientAt(url, { maxCalls: 1 }),
        now: () => OFF_PEAK,
      });
      expect(prompts).toHaveLength(1);
      expect(record.stop).toBe('call-ceiling');
    });
    await expect(
      runRewriteArm({ spec, client: clientAt('http://127.0.0.1:1/x'), now: () => OFF_PEAK, concurrency: 0 }),
    ).rejects.toThrow('concurrency must be a positive integer');
  }, 30_000);
});

describe('the record identity', () => {
  it('names the registered record and the claimed arm', () => {
    expect(LME_RWA_RECORD).toBe('poc-longmemeval-rewrite-arm-r526');
    expect(LME_RWA_CNY).toBe(9);
    expect(LME_RWA_K).toBe(2);
  });
});
