import { createServer, type AddressInfo } from 'node:http';
import { describe, expect, it } from 'vitest';
import {
  LME_REWRITE_KS,
  LME_REWRITE_LIMITATIONS,
  LME_REWRITE_METRIC,
  LME_REWRITE_SCHEMA,
  buildRewriteRecord,
  locusTargets,
  replayRewriteRecord,
  rewriteLines,
  runRewriteSelector,
  selectorRank,
  selectorTasks,
  type RewriteSpec,
} from '../longmemeval-rewrite-selector.js';
import { LlmClient } from '../model-client.js';

type RowOptions = { readonly answerText?: string; readonly noiseText?: string; readonly sessions?: number };

/** A synthetic released row: one answer session plus noise sessions that share no query token. */
function row(id: string, goldIndex: number, options: RowOptions = {}): Record<string, unknown> {
  const count = options.sessions ?? 4;
  const ids = Array.from({ length: count }, (_, position) =>
    position === goldIndex ? `answer_${id}` : `noise_${id}_${String(position)}`,
  );
  return {
    question_id: id,
    question_type: 'multi-session',
    question: 'What did you see?',
    question_date: '2023/06/01 (Thu) 10:00',
    answer: 'a smoker',
    answer_session_ids: [`answer_${id}`],
    haystack_dates: ids.map((_, position) => `2023/05/${String(position + 1).padStart(2, '0')}`),
    haystack_session_ids: ids,
    haystack_sessions: ids.map((sessionId, position) => [
      {
        role: 'user',
        content: position === goldIndex
          ? options.answerText ?? 'the user got a smoker today'
          : options.noiseText ?? 'nothing at all',
      },
    ]),
  };
}

function locusRow(id: string, ans: readonly string[], tok: readonly string[]): Record<string, unknown> {
  return { id, answerSessions: ans, tokens: [{ hash: 'h'.repeat(64), numeric: false, sessions: tok }] };
}

function ids(count: number): string[] {
  return Array.from({ length: count }, (_, index) => `t${String(index).padStart(2, '0')}`);
}

const PROVENANCE = { fullSha256: 'a'.repeat(64), locusSha256: 'b'.repeat(64), baselineSha256: 'c'.repeat(64) };

function specOf(
  full: readonly unknown[],
  locusRows: readonly unknown[],
  options: { readonly recovered?: readonly string[]; readonly miss?: readonly string[]; readonly ceiling?: { calls: number; cny: number } } = {},
): RewriteSpec {
  const tasks = selectorTasks(full, locusTargets({ tasks: locusRows }));
  const baseline = tasks.map((task) => {
    const { ranks } = selectorRank(task, []);
    return {
      id: task.id,
      ansRank: ranks.ansBase,
      tokRank: ranks.tokBase,
      missClass: (options.miss ?? []).includes(task.id) ? 'truncated' : null,
      recovered: (options.recovered ?? []).includes(task.id),
    };
  });
  return {
    model: 'deepseek-flash',
    ceiling: options.ceiling ?? { calls: 550, cny: 1 },
    tasks,
    baseline,
    unitCny: 0.003593,
    provenance: PROVENANCE,
  };
}

function rawItem(id: string, reply: string, overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id,
    promptSha256: 'd'.repeat(64),
    reply,
    usage: { promptTokens: 120, cachedTokens: 0, completionTokens: 30 },
    band: 'off_peak',
    calls: 1,
    ...overrides,
  };
}

/** Eight recovered tasks whose answer session is already at rank 1 under the base ranking. */
function coveredCorpus(count = 8): { full: Record<string, unknown>[]; locus: Record<string, unknown>[]; ids: string[] } {
  const names = ids(count);
  return {
    ids: names,
    full: names.map((id) => row(id, 0)),
    locus: names.map((id) => locusRow(id, [`answer_${id}`], [`answer_${id}`])),
  };
}

describe('the locus targets', () => {
  it('merges every token row into one session set per task', () => {
    const targets = locusTargets({
      tasks: [
        { id: 't00', answerSessions: ['a'], tokens: [{ sessions: ['a', 'b'] }, { sessions: ['b', 'c'] }] },
      ],
    });
    expect(targets.get('t00')).toEqual({ ans: ['a'], tok: ['a', 'b', 'c'] });
  });

  it('refuses every malformed locus shape', () => {
    expect(() => locusTargets(null)).toThrow('locus fixture must be an object carrying a tasks array');
    expect(() => locusTargets({})).toThrow('locus fixture must be an object carrying a tasks array');
    expect(() => locusTargets({ tasks: [1] })).toThrow('locus task must be an object');
    expect(() => locusTargets({ tasks: [{ id: '' }] })).toThrow('locus task id must be a non-empty string');
    expect(() => locusTargets({ tasks: [{ id: 't00', answerSessions: [] }] })).toThrow(
      'locus task t00 must carry a tokens array',
    );
    expect(() => locusTargets({ tasks: [{ id: 't00', answerSessions: 'a', tokens: [] }] })).toThrow(
      'locus task t00 answerSessions must be an array of strings',
    );
    expect(() => locusTargets({ tasks: [{ id: 't00', answerSessions: [1], tokens: [] }] })).toThrow(
      'locus task t00 answerSessions must be an array of strings',
    );
    expect(() => locusTargets({ tasks: [{ id: 't00', answerSessions: [], tokens: [1] }] })).toThrow(
      'locus task t00 token must be an object',
    );
    expect(() => locusTargets({ tasks: [{ id: 't00', answerSessions: [], tokens: [{ sessions: [1] }] }] })).toThrow(
      'locus task t00 token sessions must be an array of strings',
    );
    const duplicate = { id: 't00', answerSessions: [], tokens: [] };
    expect(() => locusTargets({ tasks: [duplicate, duplicate] })).toThrow('locus task t00 repeats');
  });
});

describe('resolving the released split', () => {
  it('resolves every task into sessions, question tokens and evidence indices', () => {
    const full = [row('t00', 2)];
    const tasks = selectorTasks(full, locusTargets({ tasks: [locusRow('t00', ['answer_t00'], ['answer_t00', 'noise_t00_0'])] }));
    expect(tasks).toHaveLength(1);
    const [task] = tasks;
    expect(task!.sessions.map((session) => session.id)).toEqual([
      'noise_t00_0',
      'noise_t00_1',
      'answer_t00',
      'noise_t00_3',
    ]);
    expect(task!.questionTokens).toEqual(['what', 'see']);
    expect(task!.ansIndices).toEqual([2]);
    expect(task!.tokIndices).toEqual([0, 2]);
  });

  it('drops evidence ids that are not in the haystack and refuses broken fixtures', () => {
    const full = [row('t00', 0)];
    const tasks = selectorTasks(
      full,
      locusTargets({ tasks: [locusRow('t00', ['answer_t00', 'ghost'], ['ghost'])] }),
    );
    expect(tasks[0]!.ansIndices).toEqual([0]);
    expect(tasks[0]!.tokIndices).toEqual([]);
    expect(() => selectorTasks({}, new Map())).toThrow('released fixture must be an array of rows');
    expect(() => selectorTasks([null], new Map())).toThrow('released fixture row must be an object');
    expect(() => selectorTasks(full, new Map())).toThrow('locus fixture has no row for task t00');
  });
});

describe('the two rankings on one task', () => {
  it('keeps the base rank at haystack order and pulls the matching session to the top under idf', () => {
    const [task] = selectorTasks(
      [row('t00', 2)],
      locusTargets({ tasks: [locusRow('t00', ['answer_t00'], ['answer_t00'])] }),
    );
    const { ranks, idfTopChars } = selectorRank(task!, ['smoker']);
    expect(ranks).toEqual({ ansBase: 3, tokBase: 3, ansIdf: 1, tokIdf: 1 });
    expect(idfTopChars).toEqual([
      'the user got a smoker today'.length,
      'the user got a smoker today'.length + 'nothing at all'.length,
      'the user got a smoker today'.length + 2 * 'nothing at all'.length,
      'the user got a smoker today'.length + 3 * 'nothing at all'.length,
    ]);
  });

  it('reports null ranks when a task has no evidence session at all', () => {
    const [task] = selectorTasks([row('t00', 0)], locusTargets({ tasks: [locusRow('t00', [], [])] }));
    const { ranks } = selectorRank(task!, []);
    expect(ranks).toEqual({ ansBase: null, tokBase: null, ansIdf: null, tokIdf: null });
  });
});

describe('the record builder', () => {
  it('dispatches when an affordable top-k covers all eight recoveries', () => {
    const { full, locus, ids: names } = coveredCorpus();
    const spec = specOf(full, locus, { recovered: names, miss: [names[0]!] });
    const raw = names.map((id) => rawItem(id, 'Terms:\n- smoker\n- grill'));
    const record = buildRewriteRecord(spec, raw as never, 'completed');
    expect(record.schema).toBe(LME_REWRITE_SCHEMA);
    expect(record.metric).toBe(LME_REWRITE_METRIC);
    expect(record.dataset).toEqual({ tasks: 8, misses: 1, recovered: 8, unitCny: 0.003593, rewriteCalls: 8 });
    expect(record.items[0]!.terms).toEqual(['smoker', 'grill']);
    expect(record.items[0]!.ranks).toEqual({ ansBase: 1, tokBase: 1, ansIdf: 1, tokIdf: 1 });
    expect(record.grid.map((entry) => entry.k)).toEqual([...LME_REWRITE_KS]);
    const top1 = record.grid[0]!;
    expect(top1.rewriteCalls).toBe(8);
    expect(top1.extractCalls).toBe(8);
    expect(top1.calls).toBe(16);
    expect(top1.fitsCeiling).toBe(true);
    expect(top1.ansRecall).toBe(8);
    expect(top1.ansRecallPp).toBe(100);
    expect(top1.tokRecall).toBe(8);
    expect(top1.baseAnsRecall).toBe(8);
    expect(top1.baseTokRecall).toBe(8);
    expect(top1.missCovered).toBe(1);
    expect(top1.recoveredCovered).toBe(8);
    expect(top1.projectedPp).toBe(1.6);
    expect(top1.meetsGate).toBe(true);
    expect(record.verdict.outcome).toBe('selector-dispatch');
    expect(record.verdict.dispatchRecommended).toBe(true);
    expect(record.verdict.bestAffordableK).toBe(1);
    expect(record.verdict.bestAffordableRecovered).toBe(8);
    expect(record.verdict.bestAffordablePp).toBe(1.6);
    expect(record.verdict.gateK).toBe(1);
    expect(record.verdict.reason).toContain('covers 8 of 8 recoveries');
    expect(record.verdict.reason).toContain('R526 buys the 500-task paired accuracy arm');
    expect(record.totals.tasks).toBe(8);
    expect(record.totals.calls).toBe(8);
    expect(record.totals.terms).toBe(16);
    expect(record.limitations).toEqual(LME_REWRITE_LIMITATIONS);
    expect(replayRewriteRecord(record, spec)).toEqual(record);
  });

  it('dispatches on the cheapest affordable k that covers all eight recoveries', () => {
    const names = ids(8);
    const special = row('t00', 1, { sessions: 3, answerText: 'smoker' });
    special['haystack_sessions'] = [
      [{ role: 'user', content: 'smoker grill' }],
      [{ role: 'user', content: 'smoker' }],
      [{ role: 'user', content: 'nothing' }],
    ];
    const full = [
      special,
      ...names.slice(1).map((id) => row(id, 0)),
    ];
    const locus = names.map((id) => locusRow(id, [`answer_${id}`], [`answer_${id}`]));
    const spec = specOf(full, locus, { recovered: names, miss: [] });
    const raw = names.map((id) => rawItem(id, 'smoker grill'));
    const record = buildRewriteRecord(spec, raw as never, 'completed');
    expect(record.grid[0]!.recoveredCovered).toBe(7);
    expect(record.grid[1]!.recoveredCovered).toBe(8);
    expect(record.grid[2]!.recoveredCovered).toBe(8);
    expect(record.grid[0]!.meetsGate).toBe(false);
    expect(record.grid[1]!.meetsGate).toBe(true);
    expect(record.verdict.outcome).toBe('selector-dispatch');
    expect(record.verdict.bestAffordableK).toBe(2);
    expect(record.verdict.bestAffordableRecovered).toBe(8);
    expect(record.verdict.bestAffordablePp).toBe(1.6);
    expect(record.verdict.gateK).toBe(2);
    expect(record.verdict.dispatchRecommended).toBe(true);
  });

  it('revises when the recoveries stay outside every affordable top-k', () => {
    const names = ids(8);
    const full = names.map((id) => row(id, 7, { sessions: 8, noiseText: 'what see', answerText: 'zzz' }));
    const locus = names.map((id) => locusRow(id, [`answer_${id}`], [`answer_${id}`]));
    const spec = specOf(full, locus, { recovered: names });
    const raw = names.map((id) => rawItem(id, 'smoker'));
    const record = buildRewriteRecord(spec, raw as never, 'completed');
    expect(record.items[0]!.ranks).toEqual({ ansBase: 8, tokBase: 8, ansIdf: 8, tokIdf: 8 });
    expect(record.grid[0]!.recoveredCovered).toBe(0);
    expect(record.grid[0]!.meetsGate).toBe(false);
    expect(record.grid[0]!.missCovered).toBe(0);
    expect(record.verdict.outcome).toBe('selector-revise');
    expect(record.verdict.dispatchRecommended).toBe(false);
    expect(record.verdict.bestAffordableK).toBe(1);
    expect(record.verdict.bestAffordableRecovered).toBe(0);
    expect(record.verdict.bestAffordablePp).toBe(0);
    expect(record.verdict.gateK).toBe(8);
    expect(record.verdict.reason).toContain('no affordable k covers the recoveries');
  });

  it('counts a token-evidence hit, skips a task with no evidence and reports an unreachable gate', () => {
    const names = ids(9);
    const full = names.map((id) => row(id, 0));
    const locus = names.map((id, index) => {
      if (index === 7) return locusRow(id, [], []);
      if (index === 8) return locusRow(id, [], [`answer_${id}`]);
      return locusRow(id, [`answer_${id}`], [`answer_${id}`]);
    });
    const spec = specOf(full, locus, { recovered: names, miss: [names[7]!] });
    const raw = names.map((id) => rawItem(id, 'smoker'));
    const record = buildRewriteRecord(spec, raw as never, 'completed');
    expect(record.items[7]!.ranks).toEqual({ ansBase: null, tokBase: null, ansIdf: null, tokIdf: null });
    expect(record.items[8]!.ranks).toEqual({ ansBase: null, tokBase: 1, ansIdf: null, tokIdf: 1 });
    const top1 = record.grid[0]!;
    expect(top1.ansRecall).toBe(7);
    expect(top1.tokRecall).toBe(8);
    expect(top1.baseAnsRecall).toBe(7);
    expect(top1.baseTokRecall).toBe(8);
    expect(top1.missCovered).toBe(0);
    expect(top1.recoveredCovered).toBe(8);
    expect(record.verdict.gateK).toBeNull();
    expect(record.verdict.outcome).toBe('selector-dispatch');
  });

  it('persists the peak band in the totals when the clock is in the peak window', () => {
    const { full, locus, ids: names } = coveredCorpus(2);
    const spec = specOf(full, locus);
    const raw = names.map((id) => rawItem(id, 'smoker', { band: 'peak' }));
    const record = buildRewriteRecord(spec, raw as never, 'completed');
    expect(record.items[0]!.band).toBe('peak');
    expect(record.totals.promptTokens).toBe(240);
    expect(record.totals.completionTokens).toBe(60);
    expect(record.totals.cny).toBeGreaterThan(0);
  });

  it('refuses an unknown task, a missing baseline row and a repeated item', () => {
    const { full, locus, ids: names } = coveredCorpus(1);
    const spec = specOf(full, locus);
    expect(() => buildRewriteRecord(spec, [rawItem('t99', 'smoker')] as never, 'completed')).toThrow(
      'rewrite item t99 is not a task',
    );
    expect(() => buildRewriteRecord({ ...spec, baseline: [] }, [rawItem(names[0]!, 'smoker')] as never, 'completed')).toThrow(
      `rewrite item ${names[0]} has no baseline row`,
    );
    expect(() =>
      buildRewriteRecord(spec, [rawItem(names[0]!, 'smoker'), rawItem(names[0]!, 'smoker')] as never, 'completed'),
    ).toThrow(`rewrite item ${names[0]} repeats`);
  });

  it('marks the record incomplete when the control, the stop or a ceiling fails', () => {
    const { full, locus, ids: names } = coveredCorpus(2);
    const spec = specOf(full, locus, { recovered: names });
    const raw = names.map((id) => rawItem(id, 'smoker'));
    const mismatched = specOf(full, locus, { recovered: names });
    const wrongBaseline = mismatched.baseline.map((entry) => ({ ...entry, ansRank: 99 }));
    const drift = buildRewriteRecord({ ...mismatched, baseline: wrongBaseline }, raw as never, 'completed');
    expect(drift.verdict.outcome).toBe('incomplete');
    expect(drift.verdict.reason).toContain('nothing is authorised until a complete record exists');

    const stopped = buildRewriteRecord(spec, raw.slice(0, 1) as never, 'call-ceiling');
    expect(stopped.verdict.outcome).toBe('incomplete');
    expect(stopped.stop).toBe('call-ceiling');

    const callCapped = buildRewriteRecord({ ...spec, ceiling: { calls: 0, cny: 10 } }, raw as never, 'completed');
    expect(callCapped.verdict.outcome).toBe('incomplete');
    const cnyCapped = buildRewriteRecord({ ...spec, ceiling: { calls: 10, cny: 0.0000001 } }, raw as never, 'completed');
    expect(cnyCapped.verdict.outcome).toBe('incomplete');

    const empty = buildRewriteRecord(spec, [], 'completed');
    expect(empty.totals.tasks).toBe(0);
    expect(empty.grid[0]!.ansRecallPp).toBe(0);
    expect(empty.verdict.reason).toContain('nothing is authorised until a complete record exists');
  });

  it('reports insufficient when no k fits the CNY 6 arm ceiling', () => {
    const names = ids(8);
    const big = 'the user said nothing about the garden today '.repeat(66_667);
    const full = names.map((id) => row(id, 0, { sessions: 1, answerText: big }));
    const loci = locusTargets({
      tasks: names.map((id) => locusRow(id, [`answer_${id}`], [`answer_${id}`])),
    });
    const spec: RewriteSpec = {
      model: 'deepseek-flash',
      ceiling: { calls: 550, cny: 1 },
      tasks: selectorTasks(full, loci),
      baseline: names.map((id) => ({ id, ansRank: 1, tokRank: 1, missClass: null, recovered: false })),
      unitCny: 0.003593,
      provenance: PROVENANCE,
    };
    const raw = names.map((id) => rawItem(id, 'smoker'));
    const record = buildRewriteRecord(spec, raw as never, 'completed');
    expect(record.grid[0]!.planTotalCny).toBeGreaterThan(6);
    expect(record.grid[0]!.fitsCeiling).toBe(false);
    expect(record.verdict.outcome).toBe('selector-insufficient');
    expect(record.verdict.bestAffordableK).toBe(0);
    expect(record.verdict.bestAffordableRecovered).toBe(0);
    expect(record.verdict.bestAffordablePp).toBe(0);
    expect(record.verdict.dispatchRecommended).toBe(false);
    expect(record.verdict.reason).toContain('no priced k fits the CNY 6 arm ceiling');
    expect(record.verdict.reason).toContain('the rewrite trigger is too expensive as priced');
  });

  it('replays the same bytes and flags tampering with a derived field or a reply', () => {
    const { full, locus, ids: names } = coveredCorpus(2);
    const spec = specOf(full, locus, { recovered: names });
    const raw = names.map((id) => rawItem(id, 'smoker'));
    const record = buildRewriteRecord(spec, raw as never, 'completed');
    expect(JSON.stringify(replayRewriteRecord(record, spec))).toBe(JSON.stringify(record));
    const tamperedRanks = JSON.parse(JSON.stringify(record)) as typeof record;
    (tamperedRanks.items[0] as { ranks: { ansIdf: number } }).ranks.ansIdf = 9;
    expect(JSON.stringify(replayRewriteRecord(tamperedRanks, spec))).not.toBe(JSON.stringify(tamperedRanks));
    const tamperedReply = JSON.parse(JSON.stringify(record)) as typeof record;
    (tamperedReply.items[0] as { reply: string }).reply = 'different';
    expect(JSON.stringify(replayRewriteRecord(tamperedReply, spec))).not.toBe(JSON.stringify(tamperedReply));
  });
});

describe('the reading lines', () => {
  it('prints one line per priced k plus the rewrite total and the decision', () => {
    const { full, locus, ids: names } = coveredCorpus(8);
    const spec = specOf(full, locus, { recovered: names, miss: names });
    const raw = names.map((id) => rawItem(id, 'smoker'));
    const lines = rewriteLines(buildRewriteRecord(spec, raw as never, 'completed'));
    expect(lines[0]).toBe(`metric: ${LME_REWRITE_METRIC}`);
    expect(lines[1]).toContain('top-1: calls 16 (8 rewrite + 8 extract)');
    expect(lines[1]).toContain('ansRecall 8 (100.0%) vs base 8');
    expect(lines[1]).toContain('meetsGate true');
    expect(lines).toHaveLength(7);
    expect(lines[5]).toContain('rewrites: calls 8 / 550, CNY');
    expect(lines[5]).toContain('terms 8, stop completed');
    expect(lines[6]).toContain('decision: selector-dispatch');
  });
});

type ProviderReply = { readonly status?: number; readonly body: unknown };

function successBody(content: string): ProviderReply {
  return {
    body: {
      choices: [{ message: { content } }],
      usage: { prompt_tokens: 120, prompt_cache_hit_tokens: 0, completion_tokens: 30, total_tokens: 150 },
    },
  };
}

async function withProvider(run: (url: string, prompts: string[]) => Promise<void>): Promise<void> {
  const prompts: string[] = [];
  const server = createServer((req, res) => {
    let raw = '';
    req.on('data', (chunk: Buffer) => {
      raw += String(chunk);
    });
    req.on('end', () => {
      const body = JSON.parse(raw) as { messages: { content: string }[] };
      prompts.push(body.messages[0]?.content ?? '');
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify(successBody('Terms:\n- smoker\n- smoker').body));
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

const OFF_PEAK = new Date(Date.UTC(2027, 0, 1, 20, 0, 0));
const PEAK = new Date(Date.UTC(2027, 0, 1, 2, 0, 0));

function clientAt(url: string, overrides: Partial<ConstructorParameters<typeof LlmClient>[0]> = {}): LlmClient {
  return new LlmClient({
    apiKey: 'test-key',
    model: 'deepseek-flash',
    maxCalls: 300,
    endpoint: url,
    now: () => OFF_PEAK,
    sleep: async () => undefined,
    random: () => 0,
    ...overrides,
  });
}

describe('the paid rewrite run over a loopback provider', () => {
  it('buys one call per task, parses the terms and replays byte for byte', async () => {
    const { full, locus, ids: names } = coveredCorpus(8);
    const spec = specOf(full, locus, { recovered: names });
    await withProvider(async (url, prompts) => {
      const record = await runRewriteSelector({ spec, client: clientAt(url), now: () => OFF_PEAK });
      expect(prompts).toHaveLength(8);
      expect(prompts[0]).toContain('The question was asked on 2023/06/01 (Thu) 10:00:');
      expect(record.stop).toBe('completed');
      expect(record.items[0]!.terms).toEqual(['smoker']);
      expect(record.totals.calls).toBe(8);
      expect(record.verdict.outcome).toBe('selector-dispatch');
      expect(JSON.stringify(replayRewriteRecord(record, spec))).toBe(JSON.stringify(record));
    });
  });

  it('marks the peak band when the clock is inside the peak window', async () => {
    const { full, locus, ids: names } = coveredCorpus(1);
    const spec = specOf(full, locus);
    await withProvider(async (url) => {
      const record = await runRewriteSelector({
        spec,
        client: clientAt(url, { now: () => PEAK }),
        now: () => PEAK,
      });
      expect(record.items[0]!.band).toBe('peak');
    });
  });

  it('stops at the call ceiling before the next call', async () => {
    const { full, locus } = coveredCorpus(3);
    const spec = specOf(full, locus, { ceiling: { calls: 2, cny: 1 } });
    await withProvider(async (url, prompts) => {
      const record = await runRewriteSelector({ spec, client: clientAt(url), now: () => OFF_PEAK });
      expect(prompts).toHaveLength(2);
      expect(record.stop).toBe('call-ceiling');
      expect(record.items).toHaveLength(2);
      expect(record.verdict.outcome).toBe('incomplete');
    });
  });

  it('stops at the cost ceiling before the first call', async () => {
    const { full, locus } = coveredCorpus(3);
    const spec = specOf(full, locus, { ceiling: { calls: 550, cny: 0.000001 } });
    await withProvider(async (url, prompts) => {
      const record = await runRewriteSelector({ spec, client: clientAt(url), now: () => OFF_PEAK });
      expect(prompts).toHaveLength(0);
      expect(record.stop).toBe('cost-ceiling');
      expect(record.items).toHaveLength(0);
    });
  });

  it('stops at the call ceiling when the client budget refuses the next call', async () => {
    const { full, locus } = coveredCorpus(3);
    const spec = specOf(full, locus);
    await withProvider(async (url, prompts) => {
      const record = await runRewriteSelector({
        spec,
        client: clientAt(url, { maxCalls: 1 }),
        now: () => OFF_PEAK,
      });
      expect(prompts).toHaveLength(1);
      expect(record.stop).toBe('call-ceiling');
      expect(record.items).toHaveLength(1);
    });
  });
});
