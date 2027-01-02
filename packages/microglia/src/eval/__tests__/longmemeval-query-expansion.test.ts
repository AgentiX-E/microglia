import { createServer, type AddressInfo } from 'node:http';
import { describe, expect, it } from 'vitest';
import {
  LME_EXPANSION_CONDITIONS,
  LME_EXPANSION_GOLD_SESSIONS,
  LME_EXPANSION_KS,
  LME_EXPANSION_METRIC,
  LME_EXPANSION_SCHEMA,
  LME_EXPANSION_TERMS_CAP,
  buildExpansionPrompt,
  buildExpansionRecord,
  expansionLines,
  expansionRanks,
  expansionTasks,
  idfWeight,
  parseExpansionTerms,
  rankByWeights,
  replayExpansionRecord,
  runExpansionPilot,
  type ExpansionRawItem,
  type ExpansionSpec,
} from '../longmemeval-query-expansion.js';
import { LlmClient } from '../model-client.js';

/** A task whose question shares no token with any session, so scores start tied at zero. */
function row(id: string, goldIndex: number, sessions: number): Record<string, unknown> {
  const ids = Array.from({ length: sessions }, (_, position) =>
    position === goldIndex ? `answer_${id}` : `noise_${id}_${String(position)}`,
  );
  return {
    question_id: id,
    question_type: 'multi-session',
    question: 'What did you see?',
    question_date: '2023/06/01 (Thu) 10:00',
    answer: 'a thing',
    answer_session_ids: [`answer_${id}`],
    haystack_dates: ids.map((_, position) => `2023/05/${String(position + 1).padStart(2, '0')}`),
    haystack_session_ids: ids,
    haystack_sessions: ids.map((sessionId, position) => [
      {
        role: 'user',
        content: position === goldIndex ? `nothing plus zeta${id}` : 'nothing at all',
      },
    ]),
  };
}

function taskId(index: number): string {
  return `t${String(index).padStart(2, '0')}`;
}

/** 22 targets, one gold session each, at the registered session depths. */
function corpusOf(goldIndices: readonly number[], sessions = 16): unknown[] {
  return goldIndices.map((goldIndex, index) => row(taskId(index), goldIndex, sessions));
}

const IDS22 = Array.from({ length: 22 }, (_, index) => taskId(index));

function specOf(fullFixture: unknown, recovered: readonly string[], overrides: Partial<ExpansionSpec> = {}): ExpansionSpec {
  const tasks = expansionTasks(fullFixture, IDS22);
  const baseRanks: Record<string, readonly number[]> = {};
  for (const task of tasks) {
    const { ranks } = expansionRanks(task, []);
    baseRanks[task.id] = ranks.base;
  }
  return {
    model: 'deepseek-flash',
    ceiling: { calls: 30, cny: 0.05 },
    targets: IDS22,
    fixtureSha256: 'a'.repeat(64),
    baseRanksSha256: 'b'.repeat(64),
    baseRanks,
    recovered,
    fullFixture,
    ...overrides,
  };
}

function rawItem(id: string, reply: string, overrides: Partial<ExpansionRawItem> = {}): ExpansionRawItem {
  return {
    id,
    promptSha256: 'c'.repeat(64),
    reply,
    usage: { promptTokens: 120, cachedTokens: 0, completionTokens: 30 },
    band: 'off_peak',
    calls: 1,
    ...overrides,
  };
}

describe('the expansion prompt', () => {
  it('carries the question, its date and the output contract', () => {
    const prompt = buildExpansionPrompt('What kitchen appliance did I buy 10 days ago?', '2023/03/25 (Sat) 18:26');
    expect(prompt).toContain('The question was asked on 2023/03/25 (Sat) 18:26:');
    expect(prompt).toContain('"What kitchen appliance did I buy 10 days ago?"');
    expect(prompt).toContain('Do not include words already in the question.');
    expect(prompt.endsWith('Terms:')).toBe(true);
  });
});

describe('the expansion term parser', () => {
  it('drops question tokens, comments, numbering, fences and duplicates', () => {
    const reply = [
      '```',
      'Terms:',
      '1. smoker',
      '- BBQ',
      '* grill',
      '  smoker  ',
      'kitchen appliance',
      '```',
      '',
    ].join('\n');
    expect(parseExpansionTerms(reply, ['kitchen', 'appliance'])).toEqual(['smoker', 'bbq', 'grill']);
  });

  it('keeps reply order and stops at the registered cap', () => {
    const reply = Array.from({ length: 40 }, (_, index) => `word${String(index)}`).join('\n');
    const terms = parseExpansionTerms(reply, []);
    expect(terms).toHaveLength(LME_EXPANSION_TERMS_CAP);
    expect(terms[0]).toBe('word0');
    expect(terms[LME_EXPANSION_TERMS_CAP - 1]).toBe(`word${String(LME_EXPANSION_TERMS_CAP - 1)}`);
  });

  it('returns nothing for an empty reply and keeps single-character runs out', () => {
    expect(parseExpansionTerms('', ['kitchen'])).toEqual([]);
    expect(parseExpansionTerms('a b x y', [])).toEqual([]);
  });
});

describe('the weighting and the ranker', () => {
  it('prices a token seen in one session of N above one seen everywhere', () => {
    expect(idfWeight(10, 10)).toBeCloseTo(1, 12);
    expect(idfWeight(10, 0)).toBeCloseTo(Math.log(11) + 1, 12);
    expect(idfWeight(10, 1)).toBeGreaterThan(idfWeight(10, 5));
  });

  it('ranks by summed weight and breaks ties by session order', () => {
    const sets = [new Set(['alpha']), new Set(['beta']), new Set(['alpha', 'beta'])];
    const positions = rankByWeights(sets, [
      { token: 'beta', weight: 2 },
      { token: 'alpha', weight: 1 },
    ]);
    expect(positions).toEqual([3, 2, 1]);
    const tied = rankByWeights([new Set(['alpha']), new Set(['alpha'])], [{ token: 'alpha', weight: 1 }]);
    expect(tied).toEqual([1, 2]);
  });
});

describe('target resolution', () => {
  it('resolves the 22 targets into rankable tasks with gold indices in released order', () => {
    const tasks = expansionTasks(corpusOf(IDS22.map(() => 3), 8), IDS22);
    expect(tasks).toHaveLength(22);
    expect(tasks[0]!.sessions).toHaveLength(8);
    expect(tasks[0]!.goldIndices).toEqual([3]);
    expect(tasks[0]!.questionTokens).toEqual(['what', 'see']);
    expect(tasks[0]!.gold).toEqual(['answer_t00']);
  });

  it('refuses a fixture that is not an array, a missing target, an absent gold session and empty evidence', () => {
    expect(() => expansionTasks({}, IDS22)).toThrow('released fixture must be an array of rows');
    expect(() => expansionTasks(corpusOf([0]), ['t99'])).toThrow('released fixture has no row for target t99');
    const absent = corpusOf([0], 4) as Record<string, unknown>[];
    absent[0]!['answer_session_ids'] = ['answer_t00'];
    absent[0]!['haystack_session_ids'] = ['noise_t00_0', 'noise_t00_1', 'noise_t00_2', 'noise_t00_3'];
    expect(() => expansionTasks(absent, ['t00'])).toThrow('target t00: gold session answer_t00 is not in the haystack');
    const empty = corpusOf([0], 4) as Record<string, unknown>[];
    empty[0]!['answer_session_ids'] = [];
    expect(() => expansionTasks(empty, ['t00'])).toThrow('target t00: released row names no gold evidence session');
  });
});

describe('the three conditions on one target', () => {
  it('keeps the base rank at R514 twice and promotes the gold session on a matching term', () => {
    const [task] = expansionTasks(corpusOf([6], 12), ['t00']);
    const withoutTerms = expansionRanks(task!, []);
    expect(withoutTerms.ranks.base).toEqual([7]);
    expect(withoutTerms.ranks.count).toEqual([7]);
    expect(withoutTerms.ranks.idf).toEqual([7]);
    expect(withoutTerms.termsInGold).toBe(0);
    const withTerm = expansionRanks(task!, ['zetat00']);
    expect(withTerm.ranks.base).toEqual([7]);
    expect(withTerm.ranks.count).toEqual([1]);
    expect(withTerm.ranks.idf).toEqual([1]);
    expect(withTerm.termsInGold).toBe(1);
  });

  it('places a matched term over sessions that share only the question vocabulary', () => {
    const full = [
      {
        ...row('t00', 0, 2),
        question: 'What did the user see?',
        haystack_sessions: [
          [{ role: 'user', content: 'the user saw nothing' }],
          [{ role: 'user', content: 'nothing' }],
        ],
        answer_session_ids: ['answer_t00'],
      },
    ];
    const [task] = expansionTasks(full, ['t00']);
    const terms = expansionRanks(task!, ['zebra']);
    expect(terms.ranks.base).toEqual([1]);
    expect(terms.ranks.idf).toEqual([1]);
  });
});

describe('the record builder', () => {
  const corpus = corpusOf(IDS22.map(() => 0), 6);
  const recovered = IDS22.slice(0, 8);

  it('builds the grid, the totals and the viable verdict from stored replies', () => {
    const spec = specOf(corpus, recovered);
    const raw = IDS22.map((id) => rawItem(id, 'alpha beta'));
    const record = buildExpansionRecord(spec, raw, 'completed');
    expect(record.schema).toBe(LME_EXPANSION_SCHEMA);
    expect(record.metric).toBe(LME_EXPANSION_METRIC);
    expect(record.items).toHaveLength(22);
    expect(record.items[0]!.terms).toEqual(['alpha', 'beta']);
    expect(record.items[0]!.termsInGold).toBe(0);
    expect(record.items[0]!.sessions).toBe(6);
    expect(record.items[0]!.goldSessions).toBe(1);
    // Gold sessions sit at index 0, so every condition puts them at rank 1.
    expect(record.grid.idf.goldAtK['1']).toBe(22);
    expect(record.grid.idf.fullCoverAtK['5']).toBe(22);
    expect(record.grid.idf.recoveredCoverAtK['5']).toBe(8);
    expect(record.totals.tasks).toBe(22);
    expect(record.totals.calls).toBe(22);
    expect(record.totals.terms).toBe(44);
    expect(record.totals.termsInGold).toBe(0);
    expect(record.verdict.outcome).toBe('expansion-viable');
    expect(record.verdicts.baseReproduces).toBe(true);
    expect(record.verdicts.ceilingRespected).toBe(true);
    expect(record.verdicts.planComplete).toBe(true);
    expect(record.verdicts.targetsMatched).toBe(true);
    expect(record.verdicts.promptsHashed).toBe(true);
    expect(record.verdict.reason).toContain('R525 prices the 500-task top-k arm');
    for (const condition of LME_EXPANSION_CONDITIONS) {
      for (const k of LME_EXPANSION_KS) {
        expect(record.grid[condition].goldAtK[String(k)]).toBe(22);
      }
    }
  });

  it('counts a term that occurs in the gold session', () => {
    const spec = specOf(corpus, recovered);
    const raw = IDS22.map((id, index) =>
      index === 0 ? rawItem(id, `zeta${id}`) : rawItem(id, 'alpha'),
    );
    const record = buildExpansionRecord(spec, raw, 'completed');
    expect(record.items[0]!.termsInGold).toBe(1);
    expect(record.totals.termsInGold).toBe(1);
    expect(record.items[0]!.ranks.idf).toEqual([1]);
  });

  it('reaches the partial band on the top-10 full-cover branch', () => {
    // Nine tasks have their gold session first (covered at top-5); three more sit at rank 9.
    const depths = IDS22.map((_, index) => (index < 9 ? 0 : index < 12 ? 8 : 15));
    const spec = specOf(corpusOf(depths, 16), recovered);
    const record = buildExpansionRecord(spec, IDS22.map((id) => rawItem(id, 'alpha')), 'completed');
    expect(record.grid.idf.fullCoverAtK['5']).toBe(9);
    expect(record.grid.idf.fullCoverAtK['10']).toBe(12);
    expect(record.verdict.outcome).toBe('expansion-partial');
    expect(record.verdict.reason).toContain('R525 prices the deeper feed');
  });

  it('reaches the partial band on the top-10 recovered-cover branch alone', () => {
    // Five recovered tasks rank first, three recovered rank ninth, the rest rank sixteenth.
    const depths = IDS22.map((_, index) => (index < 5 ? 0 : index < 8 ? 8 : 15));
    const spec = specOf(corpusOf(depths, 16), recovered);
    const record = buildExpansionRecord(spec, IDS22.map((id) => rawItem(id, 'alpha')), 'completed');
    expect(record.grid.idf.fullCoverAtK['5']).toBe(5);
    expect(record.grid.idf.fullCoverAtK['10']).toBe(8);
    expect(record.grid.idf.recoveredCoverAtK['10']).toBe(8);
    expect(record.verdict.outcome).toBe('expansion-partial');
  });

  it('reports expansion-insufficient when neither depth moves the recovered tasks', () => {
    const spec = specOf(corpusOf(IDS22.map(() => 15), 16), recovered);
    const record = buildExpansionRecord(spec, IDS22.map((id) => rawItem(id, 'alpha')), 'completed');
    expect(record.verdict.outcome).toBe('expansion-insufficient');
    expect(record.verdict.reason).toContain('R525 prices a write-time index');
    expect(record.grid.idf.fullCoverAtK['10']).toBe(0);
  });

  it('reports incomplete when the plan stops early or the control fails', () => {
    const spec = specOf(corpus, recovered);
    const raw = IDS22.slice(0, 21).map((id) => rawItem(id, 'alpha'));
    const stopped = buildExpansionRecord(spec, raw, 'call-ceiling');
    expect(stopped.verdict.outcome).toBe('incomplete');
    expect(stopped.verdicts.planComplete).toBe(false);
    expect(stopped.verdicts.targetsMatched).toBe(false);

    const wrongBase = buildExpansionRecord(
      { ...spec, baseRanks: { ...spec.baseRanks, t00: [9] } },
      IDS22.map((id) => rawItem(id, 'alpha')),
      'completed',
    );
    expect(wrongBase.verdicts.baseReproduces).toBe(false);
    expect(wrongBase.verdict.outcome).toBe('incomplete');
    expect(wrongBase.verdict.reason).toContain('nothing is authorised');
  });

  it('reports incomplete when the base lengths disagree or a target has no base row', () => {
    const spec = specOf(corpus, recovered);
    const lengthMismatch = buildExpansionRecord(
      { ...spec, baseRanks: { ...spec.baseRanks, t00: [1, 2] } },
      IDS22.map((id) => rawItem(id, 'alpha')),
      'completed',
    );
    expect(lengthMismatch.verdicts.baseReproduces).toBe(false);
    const missing = { ...spec.baseRanks } as Record<string, readonly number[]>;
    delete missing['t00'];
    const absent = buildExpansionRecord(
      { ...spec, baseRanks: missing },
      IDS22.map((id) => rawItem(id, 'alpha')),
      'completed',
    );
    expect(absent.verdicts.baseReproduces).toBe(false);
  });

  it('flags a ceiling breach', () => {
    const spec = specOf(corpus, recovered, { ceiling: { calls: 10, cny: 0.05 } });
    const record = buildExpansionRecord(spec, IDS22.map((id) => rawItem(id, 'alpha')), 'completed');
    expect(record.verdicts.ceilingRespected).toBe(false);
    expect(record.verdict.outcome).toBe('incomplete');
  });

  it('refuses malformed raw items and targets that are not in the plan', () => {
    const spec = specOf(corpus, recovered);
    const good = rawItem('t00', 'alpha');
    const cases: [unknown, string][] = [
      ['not an object', 'must be an object'],
      [{ ...good, id: '' }, 'id must be a non-empty string'],
      [{ ...good, promptSha256: 'nope' }, 'promptSha256 must be a sha256 hex digest'],
      [{ ...good, reply: 7 }, 'reply must be a string'],
      [{ ...good, usage: 7 }, 'usage must be an object'],
      [{ ...good, usage: { promptTokens: -1, cachedTokens: 0, completionTokens: 0 } }, 'usage.promptTokens must be a non-negative integer'],
      [{ ...good, usage: { promptTokens: 1.5, cachedTokens: 0, completionTokens: 0 } }, 'usage.promptTokens must be a non-negative integer'],
      [{ ...good, band: 'noon' }, 'band must be peak or off_peak'],
      [{ ...good, calls: -1 }, 'calls must be a non-negative integer'],
    ];
    for (const [value, message] of cases) {
      expect(() => buildExpansionRecord(spec, [value as ExpansionRawItem], 'completed')).toThrow(message);
    }
    expect(() => buildExpansionRecord(spec, [rawItem('zz', 'alpha')], 'completed')).toThrow('is not a target');
    expect(() =>
      buildExpansionRecord(spec, [rawItem('t00', 'a'), rawItem('t00', 'b')], 'completed'),
    ).toThrow('expansion item t00 repeats');
  });

  it('replays to the same bytes and refuses a tampered record', () => {
    const spec = specOf(corpus, recovered);
    const record = buildExpansionRecord(
      spec,
      IDS22.map((id, index) => rawItem(id, 'alpha', { band: index === 0 ? 'peak' : 'off_peak' })),
      'completed',
    );
    expect(JSON.stringify(replayExpansionRecord(record, spec))).toBe(JSON.stringify(record));
    const tampered: typeof record = {
      ...record,
      totals: { ...record.totals, cny: 9.9 },
    };
    expect(JSON.stringify(replayExpansionRecord(tampered, spec))).not.toBe(JSON.stringify(tampered));
  });

  it('prints one line per condition, the totals and the decision', () => {
    const spec = specOf(corpus, recovered);
    const lines = expansionLines(buildExpansionRecord(spec, IDS22.map((id) => rawItem(id, 'alpha')), 'completed'));
    expect(lines[0]).toBe(`metric: ${LME_EXPANSION_METRIC}`);
    expect(lines).toHaveLength(7);
    expect(lines[5]).toContain('terms: 22 over 22 tasks, 0 occurring in a gold session');
    expect(lines[6]).toContain('decision: expansion-viable');
  });

  it('prices a peak-band call at the peak rates', () => {
    const spec = specOf(corpus, recovered);
    const peak = buildExpansionRecord(
      spec,
      IDS22.map((id) => rawItem(id, 'alpha', { band: 'peak' })),
      'completed',
    );
    const offPeak = buildExpansionRecord(
      spec,
      IDS22.map((id) => rawItem(id, 'alpha', { band: 'off_peak' })),
      'completed',
    );
    expect(peak.totals.usd).toBeGreaterThan(offPeak.totals.usd);
    expect(peak.totals.cny).toBeGreaterThan(offPeak.totals.cny);
  });

  it('keeps the registered gold-session baseline visible in the corpus', () => {
    const tasks = expansionTasks(corpus, IDS22);
    expect(tasks.reduce((sum, task) => sum + task.gold.length, 0)).toBe(LME_EXPANSION_GOLD_SESSIONS - 47);
  });
});

type ProviderReply = { status?: number; body: Record<string, unknown> };

function successBody(content: string): ProviderReply {
  return {
    body: {
      choices: [{ message: { content } }],
      usage: {
        prompt_tokens: 120,
        prompt_cache_hit_tokens: 0,
        completion_tokens: 30,
        total_tokens: 150,
      },
    },
  };
}

async function withProvider(
  handler: (prompt: string) => ProviderReply,
  run: (url: string, prompts: string[]) => Promise<void>,
): Promise<void> {
  const prompts: string[] = [];
  const server = createServer((req, res) => {
    let raw = '';
    req.on('data', (chunk: Buffer) => {
      raw += String(chunk);
    });
    req.on('end', () => {
      const body = JSON.parse(raw) as { messages: { content: string }[] };
      const prompt = body.messages[0]?.content ?? '';
      prompts.push(prompt);
      const reply = handler(prompt);
      res.writeHead(reply.status ?? 200, { 'content-type': 'application/json' });
      res.end(JSON.stringify(reply.body));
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

describe('the paid expansion run over a loopback provider', () => {
  const corpus = corpusOf(IDS22.map(() => 3), 6);
  const recovered = IDS22.slice(0, 8);

  it('buys one call per target, parses the terms and replays byte for byte', async () => {
    const spec = specOf(corpus, recovered);
    await withProvider(
      (): ProviderReply => successBody('zeta\nnova\nnova'),
      async (url, prompts) => {
        const record = await runExpansionPilot({ spec, client: clientAt(url), now: () => OFF_PEAK });
        expect(prompts).toHaveLength(22);
        expect(prompts[0]).toContain('The question was asked on 2023/06/01 (Thu) 10:00:');
        expect(record.stop).toBe('completed');
        expect(record.items[0]!.terms).toEqual(['zeta', 'nova']);
        expect(record.items[0]!.ranks.idf).toEqual([4]);
        expect(record.totals.calls).toBe(22);
        expect(record.verdict.outcome).toBe('expansion-viable');
        expect(JSON.stringify(replayExpansionRecord(record, spec))).toBe(JSON.stringify(record));
      },
    );
  });

  it('stops at the call ceiling before the next call', async () => {
    const spec = specOf(corpus, recovered, { ceiling: { calls: 2, cny: 0.05 } });
    await withProvider(
      (): ProviderReply => successBody('zeta'),
      async (url, prompts) => {
        const record = await runExpansionPilot({ spec, client: clientAt(url), now: () => OFF_PEAK });
        expect(prompts).toHaveLength(2);
        expect(record.stop).toBe('call-ceiling');
        expect(record.items).toHaveLength(2);
        expect(record.verdict.outcome).toBe('incomplete');
      },
    );
  });

  it('stops at the cost ceiling before the first call', async () => {
    const spec = specOf(corpus, recovered, { ceiling: { calls: 30, cny: 0.000001 } });
    await withProvider(
      (): ProviderReply => successBody('zeta'),
      async (url, prompts) => {
        const record = await runExpansionPilot({ spec, client: clientAt(url), now: () => OFF_PEAK });
        expect(prompts).toHaveLength(0);
        expect(record.stop).toBe('cost-ceiling');
        expect(record.items).toHaveLength(0);
        expect(record.verdict.outcome).toBe('incomplete');
      },
    );
  });

  it('stops at the call ceiling when the client budget refuses a prompt', async () => {
    const spec = specOf(corpus, recovered);
    await withProvider(
      (): ProviderReply => successBody('zeta'),
      async (url, prompts) => {
        const record = await runExpansionPilot({
          spec,
          client: clientAt(url, { maxCalls: 1 }),
          now: () => OFF_PEAK,
        });
        expect(prompts).toHaveLength(1);
        expect(record.stop).toBe('call-ceiling');
        expect(record.items).toHaveLength(1);
      },
    );
  });
});
