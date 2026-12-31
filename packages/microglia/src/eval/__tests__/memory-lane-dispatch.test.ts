import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  CNY_PER_USD,
  DISPATCH_ARM_EMPTY,
  DISPATCH_CREDENTIAL_NAME,
  DISPATCH_LIMITATIONS,
  MEMORY_LANE_ANSWER_MAX_TOKENS,
  MEMORY_LANE_CALL_CEILING,
  MEMORY_LANE_COST_CEILING_CNY,
  MEMORY_LANE_DISPATCH_METRIC,
  MEMORY_LANE_DISPATCH_SCHEMA,
  buildMemoryLaneDispatchRecord,
  checkedMemoryConcurrency,
  dispatchCredential,
  dispatchLimitations,
  dispatchMemoryLane,
  memoryLaneDispatchLines,
  memoryLaneNameOf,
  parseJudgeVerdict,
  pricedDispatchModel,
  replayMemoryLaneDispatch,
  worstCaseCallCny,
  type DispatchSpec,
  type DispatchTurnInput,
  type MemoryLaneName,
  type RawDispatchItem,
} from '../memory-lane-dispatch.js';
import {
  locomoTasks,
  longMemEvalJudgePrompt,
  longMemEvalTasks,
  parseMemoryLaneCandidate,
  renderLocomoPrompt,
  renderLongMemEvalPrompt,
} from '../memory-lane-adapters.js';
import {
  CORTEX_ARM_LIMITATIONS,
  CORTEX_MEMORY_ARM,
  openCortexLaneArm,
} from '../memory-lane-cortex-arm.js';
import { InMemoryCortexStorage } from '../in-memory-cortex-storage.js';
import { LlmClient } from '../model-client.js';

const LONG_MEM_FIXTURE = resolve(__dirname, '../../../../../eval/fixtures/lanes/longmemeval-oracle-sample.json');
const LOCOMO_FIXTURE = resolve(__dirname, '../../../../../eval/fixtures/lanes/locomo-sample.json');
const longMemText = readFileSync(LONG_MEM_FIXTURE, 'utf8');
const locomoText = readFileSync(LOCOMO_FIXTURE, 'utf8');
const longMemTasks = longMemEvalTasks(JSON.parse(longMemText) as unknown);
const locomo = locomoTasks(JSON.parse(locomoText) as unknown);

const PEAK = new Date(Date.UTC(2026, 0, 5, 2, 0, 0));
const OFF_PEAK = new Date(Date.UTC(2026, 0, 3, 2, 0, 0));

function sha(text: string): string {
  return createHash('sha256').update(text, 'utf8').digest('hex');
}

const TURN_USAGE = { promptTokens: 1000, cachedTokens: 100, completionTokens: 500 } as const;

function turn(reply: string, overrides: Partial<DispatchTurnInput> = {}): DispatchTurnInput {
  return { reply, usage: { ...TURN_USAGE }, band: 'off_peak', calls: 1, ...overrides };
}

function lmeRow(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    question_id: 'q-1',
    question_type: 'single-session-user',
    question: 'What did the user order?',
    answer: 'tea',
    question_date: '2023/05/20 (Sat) 18:06',
    haystack_dates: ['2023/05/20 (Sat) 18:06'],
    haystack_session_ids: ['s1'],
    haystack_sessions: [[{ role: 'user', content: 'I ordered tea.' }]],
    answer_session_ids: ['s1'],
    ...overrides,
  };
}

function lmeFixture(rows: Record<string, unknown>[]): string {
  return JSON.stringify(rows);
}

function locomoFixture(): string {
  return JSON.stringify([
    {
      sample_id: 'conv-1',
      conversation: {
        speaker_a: 'Ann',
        speaker_b: 'Bob',
        session_1: [{ speaker: 'Ann', dia_id: 'D1:1', text: 'I studied adoption agencies.' }],
        session_1_date_time: '2023-05-01',
      },
      qa: [
        { question: 'What did she study?', category: 4, answer: 'adoption agencies', evidence: ['D1:1'] },
        { question: 'What did Bob say about weather?', category: 5, answer: '', evidence: ['D1:1'] },
      ],
    },
  ]);
}

function specFor(
  lane: MemoryLaneName,
  fixtureText: string,
  overrides: Partial<DispatchSpec> = {},
): DispatchSpec {
  return {
    lane,
    arm: DISPATCH_ARM_EMPTY,
    model: 'deepseek-flash',
    judge: false,
    ceiling: { calls: 24, cny: 3 },
    fixtureSha256: sha(fixtureText),
    ...overrides,
  };
}

type ProviderRequest = {
  readonly model: string;
  readonly messages: readonly { readonly role: string; readonly content: string }[];
  readonly max_tokens: number;
  readonly temperature: number;
  readonly thinking?: unknown;
};

type ProviderReply = { readonly status?: number; readonly body: unknown };

type ProviderHandler = (prompt: string, index: number, request: ProviderRequest) => ProviderReply;

async function withProvider(
  handler: ProviderHandler,
  run: (url: string, requests: ProviderRequest[], prompts: string[]) => Promise<void>,
): Promise<void> {
  const requests: ProviderRequest[] = [];
  const prompts: string[] = [];
  const server = createServer((req, res) => {
    let raw = '';
    req.on('data', (chunk: Buffer) => {
      raw += String(chunk);
    });
    req.on('end', () => {
      const body = JSON.parse(raw) as ProviderRequest;
      const prompt = body.messages[0]?.content ?? '';
      requests.push(body);
      prompts.push(prompt);
      const reply = handler(prompt, requests.length - 1, body);
      res.writeHead(reply.status ?? 200, { 'content-type': 'application/json' });
      res.end(JSON.stringify(reply.body));
    });
  });
  await new Promise<void>((done) => {
    server.listen(0, '127.0.0.1', () => done());
  });
  const port = (server.address() as AddressInfo).port;
  try {
    await run(`http://127.0.0.1:${String(port)}/chat/completions`, requests, prompts);
  } finally {
    await new Promise<void>((done) => {
      server.close(() => done());
    });
  }
}

function successBody(
  content: string,
  usage: Record<string, number> = {
    prompt_tokens: 1000,
    prompt_cache_hit_tokens: 100,
    completion_tokens: 500,
    total_tokens: 1500,
  },
): ProviderReply {
  return { body: { choices: [{ message: { content } }], usage } };
}

function clientAt(
  url: string,
  at: Date,
  overrides: Partial<ConstructorParameters<typeof LlmClient>[0]> = {},
): LlmClient {
  return new LlmClient({
    apiKey: 'test-key',
    model: 'deepseek-flash',
    maxCalls: 100,
    endpoint: url,
    now: () => at,
    sleep: async () => undefined,
    random: () => 0,
    ...overrides,
  });
}

describe('dispatch credentials, lanes and model pricing', () => {
  it('accepts the two memory lanes and refuses an unknown one', () => {
    expect(memoryLaneNameOf('longmemeval-s')).toBe('longmemeval-s');
    expect(memoryLaneNameOf('locomo10')).toBe('locomo10');
    expect(() => memoryLaneNameOf('tau2')).toThrow('unknown memory lane: tau2');
  });

  it('reads the provider key by name and refuses a missing or blank value', () => {
    expect(dispatchCredential({ [DISPATCH_CREDENTIAL_NAME]: 'sk-secret' })).toBe('sk-secret');
    expect(() => dispatchCredential({})).toThrow(`${DISPATCH_CREDENTIAL_NAME} is required`);
    expect(() => dispatchCredential({ [DISPATCH_CREDENTIAL_NAME]: '   ' })).toThrow(
      `${DISPATCH_CREDENTIAL_NAME} is required`,
    );
  });

  it('prices only models on the committed rate card and translates the provider alias', () => {
    expect(pricedDispatchModel('deepseek-flash')).toBe('deepseek-flash');
    expect(pricedDispatchModel('deepseek/deepseek-flash')).toBe('deepseek-flash');
    expect(pricedDispatchModel('deepseek-v4-pro')).toBe('deepseek-v4-pro');
    expect(() => pricedDispatchModel('gpt-4o')).toThrow('not priced on deepseek-rate-card');
    expect(() => pricedDispatchModel('')).toThrow('A model id is required');
  });

  it('bounds one call at the peak miss and output rates, rounded up', () => {
    expect(worstCaseCallCny(936, 200, 'deepseek-flash')).toBe(0.003888);
    expect(worstCaseCallCny(1000, 200, 'deepseek-flash')).toBe(0.004027);
    expect(worstCaseCallCny(1000, 200, 'deepseek-v4-pro')).toBeGreaterThan(
      worstCaseCallCny(1000, 200, 'deepseek-flash'),
    );
    expect(worstCaseCallCny(0, 0, 'deepseek-flash')).toBe(0.000139);
    expect(() => worstCaseCallCny(-1, 10, 'deepseek-flash')).toThrow('promptChars must be a non-negative integer');
    expect(() => worstCaseCallCny(1.5, 10, 'deepseek-flash')).toThrow('promptChars must be a non-negative integer');
    expect(() => worstCaseCallCny(10, -1, 'deepseek-flash')).toThrow('maxTokens must be a non-negative integer');
    expect(() => worstCaseCallCny(10, 1.5, 'deepseek-flash')).toThrow('maxTokens must be a non-negative integer');
    expect(() => worstCaseCallCny(10, 10, 'gpt-4o')).toThrow('not priced on deepseek-rate-card');
  });

  it('parses a yes or no judge reply and refuses both or neither', () => {
    expect(parseJudgeVerdict('Yes')).toBe('yes');
    expect(parseJudgeVerdict('  yes. ')).toBe('yes');
    expect(parseJudgeVerdict('No')).toBe('no');
    expect(parseJudgeVerdict('Not correct')).toBe('unparsed');
    expect(parseJudgeVerdict('yes or no')).toBe('unparsed');
    expect(parseJudgeVerdict('nothing here')).toBe('unparsed');
    expect(parseJudgeVerdict('')).toBe('unparsed');
  });
});

describe('record builder over synthetic fixtures', () => {
  it('scores one LongMemEval item per task and prices the peak band exactly', () => {
    const text = lmeFixture([lmeRow()]);
    const record = buildMemoryLaneDispatchRecord(
      specFor('longmemeval-s', text),
      text,
      [
        {
          taskId: 'q-1',
          answer: turn('tea', {
            usage: { promptTokens: 1_000_000, cachedTokens: 0, completionTokens: 0 },
            band: 'peak',
          }),
        },
      ],
      'completed',
    );
    expect(record.schema).toBe(MEMORY_LANE_DISPATCH_SCHEMA);
    expect(record.metric).toBe(MEMORY_LANE_DISPATCH_METRIC);
    expect(record.planned).toBe(1);
    expect(record.dispatched).toBe(1);
    expect(record.skipped).toBe(0);
    expect(record.stop).toBe('completed');
    expect(record.ceiling).toEqual({ calls: 24, cny: 3, cnyPerUsd: CNY_PER_USD });
    expect(record.items).toHaveLength(1);
    expect(record.items[0]?.usd).toBe(0.3);
    expect(record.items[0]?.cny).toBe(2.16);
    expect(record.totals.usd).toBe(0.3);
    expect(record.totals.cny).toBe(2.16);
    expect(record.totals.answered).toBe(1);
    expect(record.totals.parseFailures).toBe(0);
    expect(record.totals.correct).toBe(1);
    expect(record.totals.accuracy).toBe(1);
    expect(record.totals.deterministicCorrect).toBe(1);
    expect(record.totals.judgeCorrect).toBeNull();
    expect(record.totals.metricMean).toBeNull();
    expect(record.items[0]?.judgeVerdict).toBeNull();
    expect(record.items[0]?.judgeCorrect).toBeNull();
    expect(record.items[0]?.metric).toBeNull();
    expect(record.items[0]?.promptSha256).toHaveLength(64);
    expect(record.verdicts).toEqual({
      ceilingRespected: true,
      planComplete: true,
      judgeComplete: true,
      promptsHashed: true,
    });
    expect(record.limitations).toEqual(DISPATCH_LIMITATIONS);
    expect(JSON.stringify(replayMemoryLaneDispatch(record, text))).toBe(JSON.stringify(record));
  });

  it('prices the off-peak band exactly and carries both bands into one bill', () => {
    const text = lmeFixture([lmeRow(), lmeRow({ question_id: 'q-2', answer: 'coffee' })]);
    const record = buildMemoryLaneDispatchRecord(
      specFor('longmemeval-s', text),
      text,
      [
        {
          taskId: 'q-1',
          answer: turn('tea', {
            usage: { promptTokens: 1_000_000, cachedTokens: 0, completionTokens: 0 },
            band: 'off_peak',
          }),
        },
        {
          taskId: 'q-2',
          answer: turn('coffee', {
            usage: { promptTokens: 1_000_000, cachedTokens: 0, completionTokens: 0 },
            band: 'peak',
          }),
        },
      ],
      'completed',
    );
    expect(record.items[0]?.usd).toBe(0.15);
    expect(record.items[0]?.cny).toBe(1.08);
    expect(record.totals.usd).toBe(0.45);
    expect(record.totals.cny).toBe(3.24);
    expect(record.verdicts.ceilingRespected).toBe(false);
  });

  it('records an empty reply as a parse failure, not as a wrong answer', () => {
    const text = lmeFixture([lmeRow()]);
    const record = buildMemoryLaneDispatchRecord(
      specFor('longmemeval-s', text),
      text,
      [{ taskId: 'q-1', answer: turn('   ') }],
      'completed',
    );
    expect(record.items[0]?.parsed).toBe(false);
    expect(record.items[0]?.deterministicCorrect).toBe(false);
    expect(record.items[0]?.correct).toBe(false);
    expect(record.totals.answered).toBe(0);
    expect(record.totals.parseFailures).toBe(1);
    expect(record.totals.accuracy).toBe(0);
  });

  it('uses the judge verdict as correctness and hashes the exact judge prompt', () => {
    const text = lmeFixture([lmeRow(), lmeRow({ question_id: 'q-2', answer: 'coffee' })]);
    const tasks = longMemEvalTasks(JSON.parse(text) as unknown);
    const firstJudgePrompt = longMemEvalJudgePrompt(tasks[0]!, parseMemoryLaneCandidate('tea')!);
    const record = buildMemoryLaneDispatchRecord(
      specFor('longmemeval-s', text, { judge: true }),
      text,
      [
        { taskId: 'q-1', answer: turn('tea'), judge: turn('Yes') },
        { taskId: 'q-2', answer: turn('tea'), judge: turn('No') },
      ],
      'completed',
    );
    expect(record.items[0]?.judgeVerdict).toBe('yes');
    expect(record.items[0]?.judgeCorrect).toBe(true);
    expect(record.items[0]?.correct).toBe(true);
    expect(record.items[0]?.judge?.promptSha256).toBe(sha(firstJudgePrompt));
    expect(record.items[0]?.judge?.calls).toBe(1);
    expect(record.items[1]?.judgeVerdict).toBe('no');
    expect(record.items[1]?.judgeCorrect).toBe(false);
    expect(record.items[1]?.correct).toBe(false);
    expect(record.totals.judgeCorrect).toBe(1);
    expect(record.totals.correct).toBe(1);
    expect(record.totals.accuracy).toBe(0.5);
    expect(record.totals.calls).toBe(4);
    expect(record.verdicts.judgeComplete).toBe(true);
    expect(JSON.stringify(replayMemoryLaneDispatch(record, text))).toBe(JSON.stringify(record));
  });

  it('marks a judge reply that is neither yes nor no as unparsed', () => {
    const text = lmeFixture([lmeRow()]);
    const record = buildMemoryLaneDispatchRecord(
      specFor('longmemeval-s', text, { judge: true }),
      text,
      [{ taskId: 'q-1', answer: turn('tea'), judge: turn('maybe yes and no') }],
      'completed',
    );
    expect(record.items[0]?.judgeVerdict).toBe('unparsed');
    expect(record.items[0]?.judgeCorrect).toBe(false);
    expect(record.items[0]?.correct).toBe(false);
  });

  it('sends no judge turn for an unparsed reply and refuses one that was recorded', () => {
    const text = lmeFixture([lmeRow()]);
    const record = buildMemoryLaneDispatchRecord(
      specFor('longmemeval-s', text, { judge: true }),
      text,
      [{ taskId: 'q-1', answer: turn('') }],
      'completed',
    );
    expect(record.items[0]?.parsed).toBe(false);
    expect(record.items[0]?.judgeVerdict).toBe('unparsed');
    expect(record.items[0]?.judgeCorrect).toBe(false);
    expect(record.items[0]?.judge).toBeUndefined();
    expect(record.verdicts.judgeComplete).toBe(true);
    expect(() =>
      buildMemoryLaneDispatchRecord(
        specFor('longmemeval-s', text, { judge: true }),
        text,
        [{ taskId: 'q-1', answer: turn(''), judge: turn('Yes') }],
        'completed',
      ),
    ).toThrow('a judge turn was recorded for an unparsed reply');
  });

  it('keeps a last answer-only item only when the run stopped on a ceiling', () => {
    const text = lmeFixture([lmeRow(), lmeRow({ question_id: 'q-2' })]);
    const partial = buildMemoryLaneDispatchRecord(
      specFor('longmemeval-s', text, { judge: true }),
      text,
      [{ taskId: 'q-1', answer: turn('tea') }],
      'cost-ceiling',
    );
    expect(partial.stop).toBe('cost-ceiling');
    expect(partial.dispatched).toBe(1);
    expect(partial.skipped).toBe(1);
    expect(partial.items[0]?.judgeVerdict).toBe('unparsed');
    expect(partial.items[0]?.judgeCorrect).toBe(false);
    expect(partial.verdicts.planComplete).toBe(false);
    expect(partial.verdicts.judgeComplete).toBe(false);
    expect(JSON.stringify(replayMemoryLaneDispatch(partial, text))).toBe(JSON.stringify(partial));
    expect(() =>
      buildMemoryLaneDispatchRecord(
        specFor('longmemeval-s', text, { judge: true }),
        text,
        [{ taskId: 'q-1', answer: turn('tea') }],
        'completed',
      ),
    ).toThrow('judge turn missing');
  });

  it('refuses a missing judge turn on an item that is not the last one', () => {
    const text = lmeFixture([lmeRow(), lmeRow({ question_id: 'q-2' })]);
    expect(() =>
      buildMemoryLaneDispatchRecord(
        specFor('longmemeval-s', text, { judge: true }),
        text,
        [
          { taskId: 'q-1', answer: turn('tea') },
          { taskId: 'q-2', answer: turn('tea'), judge: turn('Yes') },
        ],
        'call-ceiling',
      ),
    ).toThrow('judge turn missing');
  });

  it('scores LoCoMo with the official metric, including an abstention item', () => {
    const text = locomoFixture();
    const record = buildMemoryLaneDispatchRecord(
      specFor('locomo10', text),
      text,
      [
        { taskId: 'conv-1:q0', answer: turn('adoption agencies') },
        { taskId: 'conv-1:q1', answer: turn('no information available') },
      ],
      'completed',
    );
    expect(record.items[0]?.metric).toBe(1);
    expect(record.items[0]?.deterministicCorrect).toBe(true);
    expect(record.items[0]?.judgeVerdict).toBeNull();
    expect(record.items[0]?.judgeCorrect).toBeNull();
    expect(record.items[1]?.metric).toBe(1);
    expect(record.totals.metricMean).toBe(1);
    expect(record.totals.accuracy).toBe(1);
    expect(record.totals.judgeCorrect).toBeNull();
    expect(record.verdicts.judgeComplete).toBe(true);
    expect(JSON.stringify(replayMemoryLaneDispatch(record, text))).toBe(JSON.stringify(record));
  });

  it('records an empty LoCoMo reply as metric zero and refuses a judge turn on that lane', () => {
    const text = locomoFixture();
    const record = buildMemoryLaneDispatchRecord(
      specFor('locomo10', text),
      text,
      [{ taskId: 'conv-1:q0', answer: turn('') }],
      'completed',
    );
    expect(record.items[0]?.parsed).toBe(false);
    expect(record.items[0]?.metric).toBe(0);
    expect(record.items[0]?.correct).toBe(false);
    expect(record.totals.metricMean).toBe(0);
    expect(() =>
      buildMemoryLaneDispatchRecord(
        specFor('locomo10', text),
        text,
        [{ taskId: 'conv-1:q0', answer: turn('adoption agencies'), judge: turn('Yes') }],
        'completed',
      ),
    ).toThrow('locomo10 takes no judge turn');
  });

  it('reports zero dispatched and a false plan verdict for an empty raw run', () => {
    const text = locomoFixture();
    const record = buildMemoryLaneDispatchRecord(specFor('locomo10', text), text, [], 'completed');
    expect(record.dispatched).toBe(0);
    expect(record.skipped).toBe(2);
    expect(record.totals.accuracy).toBe(0);
    expect(record.totals.metricMean).toBeNull();
    expect(record.verdicts.planComplete).toBe(false);
    expect(record.verdicts.promptsHashed).toBe(true);
    expect(record.totals.calls).toBe(0);
  });

  it('refuses a record whose calls exceed the call ceiling', () => {
    const text = lmeFixture([lmeRow()]);
    const record = buildMemoryLaneDispatchRecord(
      specFor('longmemeval-s', text, { ceiling: { calls: 1, cny: 3 } }),
      text,
      [{ taskId: 'q-1', answer: turn('tea', { calls: 2 }) }],
      'completed',
    );
    expect(record.verdicts.ceilingRespected).toBe(false);
  });

  it('applies an explicit limit and replays it', () => {
    const text = lmeFixture([lmeRow(), lmeRow({ question_id: 'q-2' })]);
    const record = buildMemoryLaneDispatchRecord(
      specFor('longmemeval-s', text, { limit: 1 }),
      text,
      [{ taskId: 'q-1', answer: turn('tea') }],
      'completed',
    );
    expect(record.fixture.tasks).toBe(2);
    expect(record.planned).toBe(1);
    expect(record.dispatched).toBe(1);
    expect(JSON.stringify(replayMemoryLaneDispatch(record, text))).toBe(JSON.stringify(record));
  });

  it('applies an offset selection and replays it', () => {
    const text = lmeFixture([lmeRow(), lmeRow({ question_id: 'q-2' })]);
    const record = buildMemoryLaneDispatchRecord(
      specFor('longmemeval-s', text, { offset: 1 }),
      text,
      [{ taskId: 'q-2', answer: turn('tea') }],
      'completed',
    );
    expect(record.fixture.tasks).toBe(2);
    expect(record.offset).toBe(1);
    expect(record.planned).toBe(1);
    expect(record.items[0]?.id).toBe('q-2');
    expect(memoryLaneDispatchLines(record).at(-1)).toBe(
      '[memory-lane-dispatch] selection offset=1',
    );
    expect(JSON.stringify(replayMemoryLaneDispatch(record, text))).toBe(JSON.stringify(record));
  });

  it('strides across tasks, records the step and replays the selection', () => {
    const text = lmeFixture([
      lmeRow(),
      lmeRow({ question_id: 'q-2' }),
      lmeRow({ question_id: 'q-3' }),
    ]);
    const record = buildMemoryLaneDispatchRecord(
      specFor('longmemeval-s', text, { stride: 2 }),
      text,
      [
        { taskId: 'q-1', answer: turn('tea') },
        { taskId: 'q-3', answer: turn('tea') },
      ],
      'completed',
    );
    expect(record.stride).toBe(2);
    expect(record.planned).toBe(2);
    expect(record.items.map((item) => item.id)).toEqual(['q-1', 'q-3']);
    expect(memoryLaneDispatchLines(record).at(-1)).toBe(
      '[memory-lane-dispatch] selection stride=2',
    );
    expect(JSON.stringify(replayMemoryLaneDispatch(record, text))).toBe(JSON.stringify(record));
    const both = buildMemoryLaneDispatchRecord(
      specFor('longmemeval-s', text, { offset: 1, stride: 2, limit: 1 }),
      text,
      [{ taskId: 'q-2', answer: turn('tea') }],
      'completed',
    );
    expect(both.items[0]?.id).toBe('q-2');
    expect(memoryLaneDispatchLines(both).at(-1)).toBe(
      '[memory-lane-dispatch] selection offset=1 stride=2',
    );
    expect(JSON.stringify(replayMemoryLaneDispatch(both, text))).toBe(JSON.stringify(both));
    for (const stride of [0, 0.5, -2]) {
      expect(() =>
        buildMemoryLaneDispatchRecord(
          specFor('longmemeval-s', text, { stride }),
          text,
          [],
          'completed',
        ),
      ).toThrow('stride must be a positive integer');
    }
    expect(() =>
      buildMemoryLaneDispatchRecord(
        specFor('longmemeval-s', text, { stride: 2, limit: 3 }),
        text,
        [],
        'completed',
      ),
    ).toThrow('limit must be an integer in [1, 2]');
  });

  it('keeps an absent or zero offset out of the record and refuses an out-of-range one', () => {
    const text = lmeFixture([lmeRow(), lmeRow({ question_id: 'q-2' })]);
    const zero = buildMemoryLaneDispatchRecord(
      specFor('longmemeval-s', text, { limit: 1, offset: 0 }),
      text,
      [{ taskId: 'q-1', answer: turn('tea') }],
      'completed',
    );
    expect('offset' in zero).toBe(false);
    expect(memoryLaneDispatchLines(zero)).toHaveLength(7);
    const good = [{ taskId: 'q-2', answer: turn('tea') }];
    for (const offset of [-1, 0.5, 2]) {
      expect(() =>
        buildMemoryLaneDispatchRecord(
          specFor('longmemeval-s', text, { offset, limit: 1 }),
          text,
          good as never,
          'completed',
        ),
      ).toThrow('offset must be an integer in [0, 1]');
    }
    expect(() =>
      buildMemoryLaneDispatchRecord(
        specFor('longmemeval-s', text, { offset: 1, limit: 2 }),
        text,
        good,
        'completed',
      ),
    ).toThrow('limit must be an integer in [1, 1]');
  });

  it('refuses malformed specs, fixtures and orders', () => {
    const text = lmeFixture([lmeRow()]);
    const good = [{ taskId: 'q-1', answer: turn('tea') }];
    expect(() =>
      buildMemoryLaneDispatchRecord(specFor('longmemeval-s', text, { lane: 'bogus' as MemoryLaneName }), text, good, 'completed'),
    ).toThrow('unknown memory lane: bogus');
    expect(() =>
      buildMemoryLaneDispatchRecord(specFor('longmemeval-s', text, { model: 'gpt-4o' }), text, good, 'completed'),
    ).toThrow('not priced on deepseek-rate-card');
    expect(() =>
      buildMemoryLaneDispatchRecord(specFor('longmemeval-s', text, { ceiling: { calls: 0, cny: 3 } }), text, good, 'completed'),
    ).toThrow('ceiling.calls must be a positive integer');
    expect(() =>
      buildMemoryLaneDispatchRecord(specFor('longmemeval-s', text, { ceiling: { calls: 1.5, cny: 3 } }), text, good, 'completed'),
    ).toThrow('ceiling.calls must be a positive integer');
    expect(() =>
      buildMemoryLaneDispatchRecord(specFor('longmemeval-s', text, { ceiling: { calls: 24, cny: 0 } }), text, good, 'completed'),
    ).toThrow('ceiling.cny must be a positive number');
    expect(() =>
      buildMemoryLaneDispatchRecord(specFor('longmemeval-s', text, { ceiling: { calls: 24, cny: Number.POSITIVE_INFINITY } }), text, good, 'completed'),
    ).toThrow('ceiling.cny must be a positive number');
    expect(() =>
      buildMemoryLaneDispatchRecord(specFor('locomo10', locomoFixture(), { judge: true }), locomoFixture(), [], 'completed'),
    ).toThrow('judge is only defined for longmemeval-s');
    expect(() =>
      buildMemoryLaneDispatchRecord(specFor('longmemeval-s', text, { fixtureSha256: '0'.repeat(64) }), text, good, 'completed'),
    ).toThrow('fixture sha256 mismatch');
    expect(() =>
      buildMemoryLaneDispatchRecord(specFor('longmemeval-s', text, { limit: 0 }), text, good, 'completed'),
    ).toThrow('limit must be an integer in [1, 1]');
    expect(() =>
      buildMemoryLaneDispatchRecord(specFor('longmemeval-s', text, { limit: 2 }), text, good, 'completed'),
    ).toThrow('limit must be an integer in [1, 1]');
    expect(() =>
      buildMemoryLaneDispatchRecord(specFor('longmemeval-s', text, { limit: 0.5 }), text, good, 'completed'),
    ).toThrow('limit must be an integer in [1, 1]');
    expect(() =>
      buildMemoryLaneDispatchRecord(specFor('longmemeval-s', text), text, [...good, ...good], 'completed'),
    ).toThrow('dispatch carries 2 items for a plan of 1');
    expect(() =>
      buildMemoryLaneDispatchRecord(specFor('longmemeval-s', text), text, [{ taskId: 'q-2', answer: turn('tea') }], 'completed'),
    ).toThrow('dispatch item 0 is q-2, but the fixture order is q-1');
    const badJson = 'not json';
    expect(() =>
      buildMemoryLaneDispatchRecord(specFor('longmemeval-s', badJson), badJson, [], 'completed'),
    ).toThrow('memory lane fixture is not JSON');
  });

  it('prints seven deterministic readback lines', () => {
    const text = lmeFixture([lmeRow()]);
    const record = buildMemoryLaneDispatchRecord(
      specFor('longmemeval-s', text),
      text,
      [{ taskId: 'q-1', answer: turn('tea') }],
      'completed',
    );
    expect(memoryLaneDispatchLines(record)).toEqual([
      `[memory-lane-dispatch] lane=longmemeval-s arm=${DISPATCH_ARM_EMPTY} model=deepseek-flash judge=false`,
      '[memory-lane-dispatch] ceiling calls=24 cny=3.0000 cnyPerUsd=7.2',
      '[memory-lane-dispatch] generation answerMaxTokens=4096 judgeMaxTokens=512',
      `[memory-lane-dispatch] fixture sha256=${sha(text)} tasks=1 planned=1 dispatched=1 skipped=0 stop=completed`,
      '[memory-lane-dispatch] items answered=1 parseFailures=0 correct=1 accuracy=1.0000 deterministicCorrect=1 judgeCorrect=null metricMean=null',
      '[memory-lane-dispatch] spend calls=1 promptTokens=1000 cachedTokens=100 completionTokens=500 usd=0.0004 cny=0.0029',
      '[memory-lane-dispatch] verdicts ceilingRespected=true planComplete=true judgeComplete=true promptsHashed=true',
    ]);
  });

  it('prints judge and LoCoMo totals with their distinctive fields', () => {
    const lmeText = lmeFixture([lmeRow()]);
    const lmeRecord = buildMemoryLaneDispatchRecord(
      specFor('longmemeval-s', lmeText, { judge: true }),
      lmeText,
      [{ taskId: 'q-1', answer: turn('tea'), judge: turn('Yes') }],
      'completed',
    );
    const lmeLines = memoryLaneDispatchLines(lmeRecord);
    expect(lmeLines[0]).toContain('judge=true');
    expect(lmeLines[4]).toContain('judgeCorrect=1');
    const locoText = locomoFixture();
    const locoRecord = buildMemoryLaneDispatchRecord(
      specFor('locomo10', locoText, { limit: 1 }),
      locoText,
      [{ taskId: 'conv-1:q0', answer: turn('adoption agencies') }],
      'completed',
    );
    const locoLines = memoryLaneDispatchLines(locoRecord);
    expect(locoLines[4]).toContain('judgeCorrect=null');
    expect(locoLines[4]).toContain('metricMean=1.0000');
    expect(locoLines[5]).toContain('calls=1');
  });

  it('replays from stored replies and catches tampering or schema drift', () => {
    const text = lmeFixture([lmeRow()]);
    const record = buildMemoryLaneDispatchRecord(
      specFor('longmemeval-s', text),
      text,
      [{ taskId: 'q-1', answer: turn('tea') }],
      'completed',
    );
    const tampered: typeof record = { ...record, totals: { ...record.totals, accuracy: 0.5 } };
    expect(JSON.stringify(replayMemoryLaneDispatch(tampered, text))).not.toBe(JSON.stringify(tampered));
    expect(() =>
      replayMemoryLaneDispatch({ ...record, schema: 'other' as typeof record.schema }, text),
    ).toThrow('dispatch record schema mismatch');
    expect(() =>
      replayMemoryLaneDispatch({ ...record, metric: 'other' as typeof record.metric }, text),
    ).toThrow('dispatch record metric mismatch');
    const changed = lmeFixture([lmeRow({ question: 'What else did the user order?' })]);
    expect(() => replayMemoryLaneDispatch(record, changed)).toThrow('fixture sha256 mismatch');
    const withJudge = buildMemoryLaneDispatchRecord(
      specFor('longmemeval-s', text, { judge: true }),
      text,
      [{ taskId: 'q-1', answer: turn('tea'), judge: turn('Yes') }],
      'completed',
    );
    const tamperedJudge: typeof withJudge = {
      ...withJudge,
      items: withJudge.items.map((item) => ({ ...item, judgeCorrect: false })),
    };
    expect(JSON.stringify(replayMemoryLaneDispatch(tamperedJudge, text))).not.toBe(
      JSON.stringify(tamperedJudge),
    );
  });
});

describe('paid dispatch over a real loopback provider', () => {
  const lmeGold = (prompt: string): string => {
    const task = longMemTasks.find((candidate) => prompt.includes(candidate.question))!;
    return task.answer;
  };

  it('answers two LongMemEval tasks with the fixture gold and replays the result', async () => {
    await withProvider(
      (_prompt, _index, request) => successBody(lmeGold(request.messages[0]!.content)),
      async (url, requests, prompts) => {
        const client = clientAt(url, PEAK);
        const record = await dispatchMemoryLane({
          lane: 'longmemeval-s',
          fixtureText: longMemText,
          client,
          now: () => PEAK,
          model: 'deepseek-flash',
          judge: false,
          ceiling: { calls: 24, cny: 3 },
          limit: 2,
        });
        expect(requests).toHaveLength(2);
        expect(requests[0]?.model).toBe('deepseek-flash');
        expect(requests[0]?.temperature).toBe(0);
        expect(requests[0]?.max_tokens).toBe(4096);
        expect(requests[0]?.messages[0]?.role).toBe('user');
        expect(prompts[0]).toContain('Question (asked at ');
        expect(prompts[0]).not.toContain('Memory notes:');
        expect(record.planned).toBe(2);
        expect(record.dispatched).toBe(2);
        expect(record.skipped).toBe(0);
        expect(record.stop).toBe('completed');
        expect(record.totals.answered).toBe(2);
        expect(record.totals.correct).toBe(2);
        expect(record.totals.accuracy).toBe(1);
        expect(record.totals.calls).toBe(2);
        expect(record.items[0]?.answer.band).toBe('peak');
        expect(record.items[0]?.answer.usage).toEqual(TURN_USAGE);
        expect(record.totals.promptTokens).toBe(2000);
        expect(record.totals.cachedTokens).toBe(200);
        expect(record.totals.completionTokens).toBe(1000);
        expect(record.totals.usd).toBe(0.0017);
        expect(record.totals.cny).toBe(0.0122);
        expect(record.verdicts.ceilingRespected).toBe(true);
        expect(record.verdicts.planComplete).toBe(true);
        expect(JSON.stringify(replayMemoryLaneDispatch(record, longMemText))).toBe(JSON.stringify(record));
        expect(memoryLaneDispatchLines(record)).toHaveLength(7);
      },
    );
  });

  it('dispatches the task after the offset rather than the fixture head', async () => {
    await withProvider(
      (_prompt, _index, request) => successBody(lmeGold(request.messages[0]!.content)),
      async (url, requests, prompts) => {
        const client = clientAt(url, OFF_PEAK);
        const record = await dispatchMemoryLane({
          lane: 'longmemeval-s',
          fixtureText: longMemText,
          client,
          now: () => OFF_PEAK,
          model: 'deepseek-flash',
          judge: false,
          ceiling: { calls: 24, cny: 3 },
          limit: 1,
          offset: 1,
        });
        expect(requests).toHaveLength(1);
        expect(prompts[0]).toContain(longMemTasks[1]!.question);
        expect(record.offset).toBe(1);
        expect(record.planned).toBe(1);
        expect(record.items[0]?.id).toBe(longMemTasks[1]!.id);
        expect(record.items[0]?.correct).toBe(true);
        expect(JSON.stringify(replayMemoryLaneDispatch(record, longMemText))).toBe(
          JSON.stringify(record),
        );
        expect(memoryLaneDispatchLines(record)).toHaveLength(8);
      },
    );
  });

  it('dispatches a strided selection and records the step', async () => {
    const text = lmeFixture([
      lmeRow(),
      lmeRow({ question_id: 'q-2', question: 'What did the user drink?' }),
      lmeRow({ question_id: 'q-3', question: 'What did the user eat?' }),
    ]);
    await withProvider(
      () => successBody('tea'),
      async (url, requests) => {
        const record = await dispatchMemoryLane({
          lane: 'longmemeval-s',
          fixtureText: text,
          client: clientAt(url, OFF_PEAK),
          now: () => OFF_PEAK,
          model: 'deepseek-flash',
          judge: false,
          ceiling: { calls: 10, cny: 3 },
          stride: 2,
        });
        expect(requests).toHaveLength(2);
        expect(record.stride).toBe(2);
        expect(record.planned).toBe(2);
        expect(record.items.map((item) => item.id)).toEqual(['q-1', 'q-3']);
        expect(memoryLaneDispatchLines(record).at(-1)).toBe(
          '[memory-lane-dispatch] selection stride=2',
        );
        expect(JSON.stringify(replayMemoryLaneDispatch(record, text))).toBe(JSON.stringify(record));
      },
    );
  });

  it('uses the default ceilings when the caller registers none', async () => {
    await withProvider(
      (_prompt, _index, request) => successBody(lmeGold(request.messages[0]!.content)),
      async (url) => {
        const client = clientAt(url, OFF_PEAK);
        const record = await dispatchMemoryLane({
          lane: 'longmemeval-s',
          fixtureText: longMemText,
          client,
          now: () => OFF_PEAK,
          model: 'deepseek-flash',
          judge: false,
          limit: 1,
        });
        expect(record.ceiling).toEqual({
          calls: MEMORY_LANE_CALL_CEILING,
          cny: MEMORY_LANE_COST_CEILING_CNY,
          cnyPerUsd: CNY_PER_USD,
        });
        expect(record.stop).toBe('completed');
        expect(record.items[0]?.answer.band).toBe('off_peak');
        expect(record.totals.usd).toBe(0.0004);
        expect(record.totals.cny).toBe(0.0029);
      },
    );
  });

  it('answers a LoCoMo task using the official metric and the conversation format', async () => {
    await withProvider(
      (_prompt, _index, request) => successBody(locomo[0]!.answer),
      async (url, requests, prompts) => {
        const client = clientAt(url, OFF_PEAK);
        const record = await dispatchMemoryLane({
          lane: 'locomo10',
          fixtureText: locomoText,
          client,
          now: () => OFF_PEAK,
          model: 'deepseek-flash',
          judge: false,
          ceiling: { calls: 24, cny: 3 },
          limit: 1,
        });
        expect(requests).toHaveLength(1);
        expect(prompts[0]).toContain('Conversation history:');
        expect(prompts[0]).toContain('[D');
        expect(record.items[0]?.metric).toBe(1);
        expect(record.totals.metricMean).toBe(1);
        expect(record.totals.accuracy).toBe(1);
        expect(record.totals.judgeCorrect).toBeNull();
        expect(record.verdicts.planComplete).toBe(true);
      },
    );
  });

  it('asks the ported judge prompt for each parsed LongMemEval answer', async () => {
    const tasks = longMemTasks.slice(0, 2);
    await withProvider(
      (prompt, index, request) => {
        if (prompt.startsWith('I will give you')) return successBody('Yes');
        return successBody(longMemTasks.find((task) => prompt.includes(task.question))!.answer);
      },
      async (url, requests, prompts) => {
        const client = clientAt(url, PEAK);
        const record = await dispatchMemoryLane({
          lane: 'longmemeval-s',
          fixtureText: longMemText,
          client,
          now: () => PEAK,
          model: 'deepseek-flash',
          judge: true,
          ceiling: { calls: 24, cny: 3 },
          limit: 2,
        });
        expect(requests).toHaveLength(4);
        expect(requests[1]?.max_tokens).toBe(512);
        expect(requests[1]?.thinking).toEqual({ type: 'disabled' });
        expect(requests[0]?.thinking).toBeUndefined();
        expect(requests[3]?.thinking).toEqual({ type: 'disabled' });
        expect(prompts[1]).toBe(
          longMemEvalJudgePrompt(tasks[0]!, parseMemoryLaneCandidate(tasks[0]!.answer)!),
        );
        expect(record.judge).toBe(true);
        expect(record.totals.judgeCorrect).toBe(2);
        expect(record.totals.correct).toBe(2);
        expect(record.totals.calls).toBe(4);
        expect(record.items[0]?.judgeVerdict).toBe('yes');
        expect(record.verdicts.judgeComplete).toBe(true);
        expect(JSON.stringify(replayMemoryLaneDispatch(record, longMemText))).toBe(JSON.stringify(record));
      },
    );
  });

  it('skips the judge call for an empty answer and continues the loop', async () => {
    await withProvider(
      (prompt, index) => {
        if (prompt.startsWith('I will give you')) return successBody('No');
        if (index === 0) return successBody('   ');
        return successBody(longMemTasks.find((task) => prompt.includes(task.question))!.answer);
      },
      async (url, requests) => {
        const client = clientAt(url, OFF_PEAK);
        const record = await dispatchMemoryLane({
          lane: 'longmemeval-s',
          fixtureText: longMemText,
          client,
          now: () => OFF_PEAK,
          model: 'deepseek-flash',
          judge: true,
          ceiling: { calls: 24, cny: 3 },
          limit: 2,
        });
        expect(requests).toHaveLength(3);
        expect(record.items[0]?.parsed).toBe(false);
        expect(record.items[0]?.judge).toBeUndefined();
        expect(record.items[1]?.judgeVerdict).toBe('no');
        expect(record.totals.parseFailures).toBe(1);
        expect(record.totals.answered).toBe(1);
        expect(record.totals.judgeCorrect).toBe(0);
        expect(record.verdicts.judgeComplete).toBe(true);
      },
    );
  });

  it('stops before the call that would exceed the call ceiling', async () => {
    await withProvider(
      (_prompt, _index, request) => successBody(lmeGold(request.messages[0]!.content)),
      async (url, requests) => {
        const client = clientAt(url, OFF_PEAK);
        const record = await dispatchMemoryLane({
          lane: 'longmemeval-s',
          fixtureText: longMemText,
          client,
          now: () => OFF_PEAK,
          model: 'deepseek-flash',
          judge: false,
          ceiling: { calls: 1, cny: 3 },
          limit: 3,
        });
        expect(requests).toHaveLength(1);
        expect(record.stop).toBe('call-ceiling');
        expect(record.dispatched).toBe(1);
        expect(record.skipped).toBe(2);
        expect(record.totals.calls).toBe(1);
        expect(record.verdicts.ceilingRespected).toBe(true);
        expect(record.verdicts.planComplete).toBe(false);
      },
    );
  });

  it('refuses the first call when the worst-case bound does not fit the cost ceiling', async () => {
    await withProvider(
      () => successBody('never sent'),
      async (url, requests) => {
        const client = clientAt(url, OFF_PEAK);
        const record = await dispatchMemoryLane({
          lane: 'locomo10',
          fixtureText: locomoText,
          client,
          now: () => OFF_PEAK,
          model: 'deepseek-flash',
          judge: false,
          ceiling: { calls: 24, cny: 0.000001 },
          limit: 2,
        });
        expect(requests).toHaveLength(0);
        expect(record.stop).toBe('cost-ceiling');
        expect(record.dispatched).toBe(0);
        expect(record.items).toEqual([]);
        expect(record.totals.accuracy).toBe(0);
        expect(record.totals.metricMean).toBeNull();
        expect(record.totals.cny).toBe(0);
        expect(record.verdicts.ceilingRespected).toBe(true);
        expect(record.verdicts.planComplete).toBe(false);
      },
    );
  });

  it('stops after a reply whose spend leaves no room for the next bound call', async () => {
    await withProvider(
      (_prompt, _index, request) =>
        successBody(lmeGold(request.messages[0]!.content), {
          prompt_tokens: 600_000,
          completion_tokens: 0,
          total_tokens: 600_000,
        }),
      async (url, requests) => {
        const client = clientAt(url, PEAK);
        const record = await dispatchMemoryLane({
          lane: 'longmemeval-s',
          fixtureText: longMemText,
          client,
          now: () => PEAK,
          model: 'deepseek-flash',
          judge: false,
          ceiling: { calls: 24, cny: 1.3 },
          limit: 2,
        });
        expect(requests).toHaveLength(1);
        expect(record.stop).toBe('cost-ceiling');
        expect(record.dispatched).toBe(1);
        expect(record.totals.cny).toBe(1.296);
        expect(record.verdicts.ceilingRespected).toBe(true);
      },
    );
  });

  it('keeps an answer-only last item when the call ceiling stops the judge call', async () => {
    await withProvider(
      (prompt) =>
        prompt.startsWith('I will give you')
          ? successBody('Yes')
          : successBody(longMemTasks.find((task) => prompt.includes(task.question))!.answer),
      async (url, requests) => {
        const client = clientAt(url, OFF_PEAK);
        const record = await dispatchMemoryLane({
          lane: 'longmemeval-s',
          fixtureText: longMemText,
          client,
          now: () => OFF_PEAK,
          model: 'deepseek-flash',
          judge: true,
          ceiling: { calls: 1, cny: 3 },
          limit: 2,
        });
        expect(requests).toHaveLength(1);
        expect(record.stop).toBe('call-ceiling');
        expect(record.items[0]?.judge).toBeUndefined();
        expect(record.items[0]?.judgeVerdict).toBe('unparsed');
        expect(record.verdicts.judgeComplete).toBe(false);
        expect(record.verdicts.planComplete).toBe(false);
      },
    );
  });

  it('keeps an answer-only last item when the cost ceiling stops the judge call', async () => {
    const longGold = `tea ${'x'.repeat(20000)}`;
    const text = lmeFixture([lmeRow({ answer: longGold })]);
    await withProvider(
      () => successBody('not the answer'),
      async (url, requests) => {
        const client = clientAt(url, OFF_PEAK);
        const record = await dispatchMemoryLane({
          lane: 'longmemeval-s',
          fixtureText: text,
          client,
          now: () => OFF_PEAK,
          model: 'deepseek-flash',
          judge: true,
          ceiling: { calls: 24, cny: 0.037 },
          limit: 1,
        });
        expect(requests).toHaveLength(1);
        expect(record.stop).toBe('cost-ceiling');
        expect(record.items[0]?.judge).toBeUndefined();
        expect(record.items[0]?.judgeVerdict).toBe('unparsed');
        expect(record.verdicts.judgeComplete).toBe(false);
        expect(record.verdicts.ceilingRespected).toBe(true);
      },
    );
  });

  it('records zero-usage replies through the clock fallback without inventing a cost', async () => {
    await withProvider(
      (_prompt, _index, request) => ({ body: { choices: [{ message: { content: lmeGold(request.messages[0]!.content) } }] } }),
      async (url) => {
        const client = clientAt(url, OFF_PEAK);
        const record = await dispatchMemoryLane({
          lane: 'longmemeval-s',
          fixtureText: longMemText,
          client,
          now: () => OFF_PEAK,
          model: 'deepseek-flash',
          judge: false,
          ceiling: { calls: 24, cny: 3 },
          limit: 1,
        });
        expect(record.items[0]?.answer.usage).toEqual({
          promptTokens: 0,
          cachedTokens: 0,
          completionTokens: 0,
        });
        expect(record.items[0]?.answer.band).toBe('off_peak');
        expect(record.totals.usd).toBe(0);
        expect(record.totals.cny).toBe(0);
        expect(record.totals.correct).toBe(1);
      },
    );
  });

  it('turns a client budget refusal into a call-ceiling stop', async () => {
    await withProvider(
      () => ({ status: 500, body: { error: 'down' } }),
      async (url, requests) => {
        const client = clientAt(url, OFF_PEAK, { maxCalls: 1 });
        const record = await dispatchMemoryLane({
          lane: 'longmemeval-s',
          fixtureText: longMemText,
          client,
          now: () => OFF_PEAK,
          model: 'deepseek-flash',
          judge: false,
          ceiling: { calls: 5, cny: 3 },
          limit: 2,
        });
        expect(requests).toHaveLength(1);
        expect(record.stop).toBe('call-ceiling');
        expect(record.dispatched).toBe(0);
        expect(record.totals.calls).toBe(0);
      },
    );
  });

  it('turns a judge-time client budget refusal into a partial answer-only item', async () => {
    await withProvider(
      (prompt) =>
        successBody(
          prompt.startsWith('I will give you')
            ? 'Yes'
            : longMemTasks.find((task) => prompt.includes(task.question))!.answer,
        ),
      async (url, requests) => {
        const client = clientAt(url, OFF_PEAK, { maxCalls: 1 });
        const record = await dispatchMemoryLane({
          lane: 'longmemeval-s',
          fixtureText: longMemText,
          client,
          now: () => OFF_PEAK,
          model: 'deepseek-flash',
          judge: true,
          ceiling: { calls: 5, cny: 3 },
          limit: 1,
        });
        expect(requests).toHaveLength(1);
        expect(record.stop).toBe('call-ceiling');
        expect(record.items[0]?.answer.reply.length).toBeGreaterThan(0);
        expect(record.items[0]?.judge).toBeUndefined();
        expect(record.verdicts.judgeComplete).toBe(false);
      },
    );
  });

  it('surfaces a provider refusal instead of reporting an empty run', async () => {
    await withProvider(
      () => ({ status: 400, body: { error: { message: 'bad model' } } }),
      async (url) => {
        const client = clientAt(url, OFF_PEAK);
        await expect(
          dispatchMemoryLane({
            lane: 'longmemeval-s',
            fixtureText: longMemText,
            client,
            now: () => OFF_PEAK,
            model: 'deepseek-flash',
            judge: false,
            ceiling: { calls: 24, cny: 3 },
            limit: 1,
          }),
        ).rejects.toThrow('the provider refused the request');
      },
    );
  });

  it('dispatches every fixture task when no limit is registered', async () => {
    const text = lmeFixture([lmeRow()]);
    await withProvider(
      () => successBody('tea'),
      async (url, requests) => {
        const client = clientAt(url, OFF_PEAK);
        const record = await dispatchMemoryLane({
          lane: 'longmemeval-s',
          fixtureText: text,
          client,
          now: () => OFF_PEAK,
          model: 'deepseek-flash',
          judge: false,
        });
        expect(requests).toHaveLength(1);
        expect(record.planned).toBe(1);
        expect(record.dispatched).toBe(1);
        expect(record.totals.correct).toBe(1);
        expect(JSON.stringify(replayMemoryLaneDispatch(record, text))).toBe(JSON.stringify(record));
      },
    );
  });

  it('refuses judge mode on LoCoMo before the first call', async () => {
    await withProvider(
      () => successBody('never sent'),
      async (url, requests) => {
        const client = clientAt(url, OFF_PEAK);
        await expect(
          dispatchMemoryLane({
            lane: 'locomo10',
            fixtureText: locomoText,
            client,
            now: () => OFF_PEAK,
            model: 'deepseek-flash',
            judge: true,
            ceiling: { calls: 24, cny: 3 },
            limit: 1,
          }),
        ).rejects.toThrow('judge is only defined for longmemeval-s');
        expect(requests).toHaveLength(0);
      },
    );
  });
});

describe('memory arm packs in the record', () => {
  const pack = {
    rendered: '- [2023/05/20 (Sat) 18:06] (s1) user: I ordered tea.',
    ids: ['q-1#m0000'],
  };

  it('hashes the prompt with the pack, records it and replays byte for byte', () => {
    const text = lmeFixture([lmeRow()]);
    const baseline = buildMemoryLaneDispatchRecord(
      specFor('longmemeval-s', text),
      text,
      [{ taskId: 'q-1', answer: turn('tea') }],
      'completed',
    );
    const withPack = buildMemoryLaneDispatchRecord(
      specFor('longmemeval-s', text, { arm: CORTEX_MEMORY_ARM }),
      text,
      [{ taskId: 'q-1', answer: turn('tea'), pack }],
      'completed',
    );
    const task = longMemEvalTasks(JSON.parse(text) as unknown)[0]!;
    expect(withPack.arm).toBe(CORTEX_MEMORY_ARM);
    expect(withPack.items[0]?.pack).toEqual(pack);
    expect(withPack.items[0]?.promptSha256).toBe(sha(renderLongMemEvalPrompt(task, pack)));
    expect(withPack.items[0]?.promptSha256).not.toBe(baseline.items[0]?.promptSha256);
    expect(withPack.items[0]?.correct).toBe(true);
    expect(withPack.totals.correct).toBe(1);
    expect(withPack.limitations).toEqual(dispatchLimitations(CORTEX_MEMORY_ARM));
    expect(withPack.limitations).not.toContain(
      'the arm carries an empty memory pack: this validates the paid dispatch path, not the memory mechanism',
    );
    for (const line of CORTEX_ARM_LIMITATIONS) expect(withPack.limitations).toContain(line);
    expect(JSON.stringify(replayMemoryLaneDispatch(withPack, text))).toBe(JSON.stringify(withPack));
  });

  it('records the pack on a LoCoMo item and replays it', () => {
    const text = locomoFixture();
    const locomoPack = { rendered: '- [D1:1 @ 2023-05-01] Ann: I studied adoption agencies.', ids: ['conv-1:q0#m0000'] };
    const record = buildMemoryLaneDispatchRecord(
      specFor('locomo10', text, { arm: CORTEX_MEMORY_ARM, limit: 1 }),
      text,
      [{ taskId: 'conv-1:q0', answer: turn('adoption agencies'), pack: locomoPack }],
      'completed',
    );
    const task = locomoTasks(JSON.parse(text) as unknown)[0]!;
    expect(record.items[0]?.pack).toEqual(locomoPack);
    expect(record.items[0]?.promptSha256).toBe(sha(renderLocomoPrompt(task, locomoPack)));
    expect(record.totals.metricMean).toBe(1);
    expect(JSON.stringify(replayMemoryLaneDispatch(record, text))).toBe(JSON.stringify(record));
  });

  it('refuses a pack on the baseline arm and a missing or malformed pack on a memory arm', () => {
    const text = lmeFixture([lmeRow()]);
    const base = [{ taskId: 'q-1', answer: turn('tea') }];
    expect(() =>
      buildMemoryLaneDispatchRecord(specFor('longmemeval-s', text), text, [{ ...base[0]!, pack }], 'completed'),
    ).toThrow('the no-memory arm records no pack');
    const spec = specFor('longmemeval-s', text, { arm: CORTEX_MEMORY_ARM });
    expect(() => buildMemoryLaneDispatchRecord(spec, text, base, 'completed')).toThrow(
      'a memory arm must record its pack',
    );
    const badRendered = { rendered: 7 as unknown as string, ids: [] };
    expect(() =>
      buildMemoryLaneDispatchRecord(spec, text, [{ ...base[0]!, pack: badRendered }], 'completed'),
    ).toThrow('pack must carry a rendered string and string ids');
    const badIds = { rendered: 'x', ids: [3 as unknown as string] };
    expect(() =>
      buildMemoryLaneDispatchRecord(spec, text, [{ ...base[0]!, pack: badIds }], 'completed'),
    ).toThrow('pack must carry a rendered string and string ids');
    const notArray = { rendered: 'x', ids: 'q-1#m0000' as unknown as string[] };
    expect(() =>
      buildMemoryLaneDispatchRecord(spec, text, [{ ...base[0]!, pack: notArray }], 'completed'),
    ).toThrow('pack must carry a rendered string and string ids');
  });

  it('replaces the sample wording when the record covers the full official split', () => {
    const text = lmeFixture(Array.from({ length: 500 }, (_, index) => lmeRow({ question_id: `q-${String(index)}` })));
    const empty = buildMemoryLaneDispatchRecord(specFor('longmemeval-s', text), text, [], 'completed');
    expect(empty.fixture.tasks).toBe(500);
    expect(empty.limitations[0]).toContain('the dispatch scores the full official split');
    expect(empty.limitations.join(' ')).not.toContain('fixture-sized sample');
    const arm = buildMemoryLaneDispatchRecord(
      specFor('longmemeval-s', text, { arm: CORTEX_MEMORY_ARM }),
      text,
      [],
      'completed',
    );
    expect(arm.limitations.join(' ')).not.toContain('six-question and five-question excerpt');
    expect(arm.limitations.join(' ')).toContain('harness over the full official split');
  });

  it('selects limitations by arm and catches a record whose item lost its pack', () => {
    expect(dispatchLimitations(DISPATCH_ARM_EMPTY)).toEqual(DISPATCH_LIMITATIONS);
    const text = lmeFixture([lmeRow()]);
    const record = buildMemoryLaneDispatchRecord(
      specFor('longmemeval-s', text, { arm: CORTEX_MEMORY_ARM }),
      text,
      [{ taskId: 'q-1', answer: turn('tea'), pack }],
      'completed',
    );
    const stripped: typeof record = {
      ...record,
      items: record.items.map((item) => ({ ...item, pack: undefined })),
    };
    expect(() => replayMemoryLaneDispatch(stripped, text)).toThrow('a memory arm must record its pack');
  });
});

describe('paid dispatch of the cortex arm over a real loopback provider', () => {
  const lmeGold = (prompt: string): string => {
    const task = longMemTasks.find((candidate) => prompt.includes(candidate.question))!;
    return task.answer;
  };

  it('sends the cortex pack in the prompt and records it', async () => {
    await withProvider(
      (_prompt, _index, request) => successBody(lmeGold(request.messages[0]!.content)),
      async (url, requests, prompts) => {
        const arm = await openCortexLaneArm({ storage: new InMemoryCortexStorage() });
        try {
          const record = await dispatchMemoryLane({
            lane: 'longmemeval-s',
            fixtureText: longMemText,
            client: clientAt(url, PEAK),
            now: () => PEAK,
            model: 'deepseek-flash',
            judge: false,
            ceiling: { calls: 24, cny: 3 },
            limit: 1,
            arm,
          });
          expect(requests).toHaveLength(1);
          expect(prompts[0]).toContain('Memory notes:');
          expect(prompts[0]).toContain('\n- [');
          expect(record.arm).toBe(CORTEX_MEMORY_ARM);
          expect(record.items[0]?.pack?.ids.length).toBeGreaterThan(0);
          expect(record.items[0]?.pack?.rendered.length).toBeGreaterThan(0);
          expect(record.items[0]?.parsed).toBe(true);
          expect(record.stop).toBe('completed');
          expect(record.limitations).toEqual(dispatchLimitations(CORTEX_MEMORY_ARM));
          expect(JSON.stringify(replayMemoryLaneDispatch(record, longMemText))).toBe(JSON.stringify(record));
          expect(memoryLaneDispatchLines(record)[0]).toContain(`arm=${CORTEX_MEMORY_ARM}`);
        } finally {
          await arm.close();
        }
      },
    );
  });

  it('keeps the pack on a judge-refused item of the cortex arm', async () => {
    await withProvider(
      (prompt) =>
        successBody(
          prompt.startsWith('I will give you')
            ? 'Yes'
            : longMemTasks.find((task) => prompt.includes(task.question))!.answer,
        ),
      async (url, requests) => {
        const arm = await openCortexLaneArm({ storage: new InMemoryCortexStorage() });
        try {
          const client = clientAt(url, OFF_PEAK, { maxCalls: 1 });
          const record = await dispatchMemoryLane({
            lane: 'longmemeval-s',
            fixtureText: longMemText,
            client,
            now: () => OFF_PEAK,
            model: 'deepseek-flash',
            judge: true,
            ceiling: { calls: 5, cny: 3 },
            limit: 1,
            arm,
          });
          expect(requests).toHaveLength(1);
          expect(record.arm).toBe(CORTEX_MEMORY_ARM);
          expect(record.stop).toBe('call-ceiling');
          expect(record.items[0]?.judge).toBeUndefined();
          expect(record.items[0]?.pack?.ids.length).toBeGreaterThan(0);
          expect(JSON.stringify(replayMemoryLaneDispatch(record, longMemText))).toBe(JSON.stringify(record));
        } finally {
          await arm.close();
        }
      },
    );
  });
});

describe('memory-only evidence arms', () => {
  const notesPack = {
    rendered: '- [2023/05/19 (Fri) 10:00] (s1) user: I ordered tea.',
    ids: ['q-1#m0000'],
  };

  it('withholds the transcript, hashes the notes-only prompt and replays byte for byte', () => {
    const text = lmeFixture([lmeRow()]);
    const record = buildMemoryLaneDispatchRecord(
      specFor('longmemeval-s', text, { arm: 'cortex-notes', evidence: 'memory-only' }),
      text,
      [{ taskId: 'q-1', answer: turn('tea'), pack: notesPack }],
      'completed',
    );
    const task = longMemEvalTasks(JSON.parse(text) as unknown)[0]!;
    expect(record.evidence).toBe('memory-only');
    expect(record.items[0]?.promptSha256).toBe(sha(renderLongMemEvalPrompt(task, notesPack, 'memory-only')));
    expect(record.items[0]?.promptSha256).not.toBe(sha(renderLongMemEvalPrompt(task, notesPack)));
    expect(record.items[0]?.correct).toBe(true);
    expect(record.limitations).toEqual(dispatchLimitations('cortex-notes'));
    expect(record.limitations).toContain(
      'the transcript is withheld in this arm: the rendered memory notes are the only evidence the answer sees',
    );
    expect(JSON.stringify(replayMemoryLaneDispatch(record, text))).toBe(JSON.stringify(record));
    const stripped: typeof record = { ...record, evidence: undefined };
    expect(JSON.stringify(replayMemoryLaneDispatch(stripped, text))).not.toBe(JSON.stringify(record));
  });

  it('records the notes-only mode on LoCoMo and keeps the official metric', () => {
    const text = locomoFixture();
    const locomoPack = { rendered: '- [D1:1 @ 2023-05-01] Ann: I studied adoption agencies.', ids: ['conv-1:q0#m0000'] };
    const record = buildMemoryLaneDispatchRecord(
      specFor('locomo10', text, { arm: 'cortex-notes', evidence: 'memory-only', limit: 1 }),
      text,
      [{ taskId: 'conv-1:q0', answer: turn('adoption agencies'), pack: locomoPack }],
      'completed',
    );
    const task = locomoTasks(JSON.parse(text) as unknown)[0]!;
    expect(record.evidence).toBe('memory-only');
    expect(record.items[0]?.promptSha256).toBe(sha(renderLocomoPrompt(task, locomoPack, 'memory-only')));
    expect(record.totals.metricMean).toBe(1);
    expect(JSON.stringify(replayMemoryLaneDispatch(record, text))).toBe(JSON.stringify(record));
  });

  it('refuses a notes-only spec on the baseline arm and an unknown evidence word', () => {
    const text = lmeFixture([lmeRow()]);
    const raw = [{ taskId: 'q-1', answer: turn('tea') }];
    expect(() =>
      buildMemoryLaneDispatchRecord(
        specFor('longmemeval-s', text, { evidence: 'memory-only' }),
        text,
        raw,
        'completed',
      ),
    ).toThrow('the no-memory arm cannot withhold the transcript');
    expect(() =>
      buildMemoryLaneDispatchRecord(
        specFor('longmemeval-s', text, { arm: 'cortex-notes', evidence: 'notes' as unknown as 'memory-only' }),
        text,
        [{ taskId: 'q-1', answer: turn('tea'), pack: notesPack }],
        'completed',
      ),
    ).toThrow("dispatch evidence must be transcript or memory-only, not 'notes'");
  });

  it('sends a notes-only prompt over the loopback provider and records the arm', async () => {
    await withProvider(
      (_prompt, _index, request) => successBody(request.messages[0]!.content.includes('tea') ? 'tea' : 'unknown'),
      async (url, requests, prompts) => {
        const arm = {
          name: 'cortex-notes',
          evidence: 'memory-only' as const,
          packFor: async () => notesPack,
        };
        const record = await dispatchMemoryLane({
          lane: 'longmemeval-s',
          fixtureText: longMemText,
          client: clientAt(url, PEAK),
          now: () => PEAK,
          model: 'deepseek-flash',
          judge: false,
          ceiling: { calls: 24, cny: 3 },
          limit: 1,
          arm,
        });
        expect(requests).toHaveLength(1);
        expect(prompts[0]).toBe(renderLongMemEvalPrompt(longMemTasks[0]!, notesPack, 'memory-only'));
        expect(prompts[0]).not.toContain(longMemTasks[0]!.history[0]!.content);
        expect(record.arm).toBe('cortex-notes');
        expect(record.evidence).toBe('memory-only');
        expect(record.limitations).toEqual(dispatchLimitations('cortex-notes'));
        expect(JSON.stringify(replayMemoryLaneDispatch(record, longMemText))).toBe(JSON.stringify(record));
        expect(memoryLaneDispatchLines(record)[0]).toContain('arm=cortex-notes');
      },
    );
  });

  it('hashes the concise prompt for a concise arm and keeps the plain prompt for the default arm', () => {
    const text = locomoFixture();
    const locomoPack = { rendered: notesPack.rendered, ids: notesPack.ids };
    const concise = buildMemoryLaneDispatchRecord(
      specFor('locomo10', text, { arm: 'cortex-notes-stem-concise', evidence: 'memory-only', limit: 1 }),
      text,
      [{ taskId: 'conv-1:q0', answer: turn('adoption agencies'), pack: locomoPack }],
      'completed',
    );
    const task = locomoTasks(JSON.parse(text) as unknown)[0]!;
    expect(concise.items[0]?.promptSha256).toBe(sha(renderLocomoPrompt(task, locomoPack, 'memory-only', 'concise')));
    expect(concise.items[0]?.promptSha256).not.toBe(
      sha(renderLocomoPrompt(task, locomoPack, 'memory-only', 'plain')),
    );
    expect(concise.limitations[concise.limitations.length - 1]).toContain('style=concise');
    expect(JSON.stringify(replayMemoryLaneDispatch(concise, text))).toBe(JSON.stringify(concise));
    const plain = buildMemoryLaneDispatchRecord(
      specFor('locomo10', text, { arm: 'cortex-notes-stem', evidence: 'memory-only', limit: 1 }),
      text,
      [{ taskId: 'conv-1:q0', answer: turn('adoption agencies'), pack: locomoPack }],
      'completed',
    );
    expect(plain.items[0]?.promptSha256).toBe(sha(renderLocomoPrompt(task, locomoPack, 'memory-only')));
  });

  it('scores a rehearsal arm on its final Answer: line and replays the verdict byte for byte', () => {
    const text = lmeFixture([lmeRow()]);
    const arm = 'cortex-notes-window-stem-time-budget48k-rehearsal';
    const rehearsal = '- 2023/05/19: user ordered tea.\nAnswer: tea';
    const record = buildMemoryLaneDispatchRecord(
      specFor('longmemeval-s', text, { arm, evidence: 'memory-only', judge: true }),
      text,
      [{ taskId: 'q-1', answer: turn(rehearsal), judge: turn('yes'), pack: notesPack }],
      'completed',
    );
    const task = longMemEvalTasks(JSON.parse(text) as unknown)[0]!;
    expect(record.arm).toBe(arm);
    expect(record.items[0]?.promptSha256).toBe(
      sha(renderLongMemEvalPrompt(task, notesPack, 'memory-only', 'rehearsal')),
    );
    expect(record.items[0]?.judge?.promptSha256).toBe(sha(longMemEvalJudgePrompt(task, { text: 'tea' })));
    expect(record.items[0]?.deterministicCorrect).toBe(true);
    expect(record.items[0]?.judgeVerdict).toBe('yes');
    expect(record.items[0]?.judgeCorrect).toBe(true);
    expect(record.limitations.some((line) => line.startsWith('read-side rehearsal style (Chain-of-Note)'))).toBe(true);
    expect(JSON.stringify(replayMemoryLaneDispatch(record, text))).toBe(JSON.stringify(record));
    // a scratchpad that quotes the gold value but answers differently is scored wrong, not credited
    const wrongFinal = buildMemoryLaneDispatchRecord(
      specFor('longmemeval-s', text, { arm, evidence: 'memory-only' }),
      text,
      [{ taskId: 'q-1', answer: turn('- user ordered tea\nAnswer: coffee'), pack: notesPack }],
      'completed',
    );
    expect(wrongFinal.items[0]?.parsed).toBe(true);
    expect(wrongFinal.items[0]?.deterministicCorrect).toBe(false);
    expect(JSON.stringify(replayMemoryLaneDispatch(wrongFinal, text))).toBe(JSON.stringify(wrongFinal));
  });

  it('sends the rehearsal prompt and judges the final answer over the loopback provider', async () => {
    const arm = 'cortex-notes-window-stem-time-budget48k-rehearsal';
    await withProvider(
      (prompt) => successBody(prompt.includes('Model Response: tea') ? 'yes' : '- 2023/05/19: ordered tea.\nAnswer: tea'),
      async (url, requests, prompts) => {
        const record = await dispatchMemoryLane({
          lane: 'longmemeval-s',
          fixtureText: longMemText,
          client: clientAt(url, PEAK),
          now: () => PEAK,
          model: 'deepseek-flash',
          judge: true,
          ceiling: { calls: 24, cny: 3 },
          limit: 1,
          arm: {
            name: arm,
            evidence: 'memory-only',
            packFor: async () => notesPack,
          },
        });
        expect(requests).toHaveLength(2);
        expect(prompts[0]).toBe(renderLongMemEvalPrompt(longMemTasks[0]!, notesPack, 'memory-only', 'rehearsal'));
        expect(prompts[1]).toContain('Model Response: tea');
        expect(prompts[1]).not.toContain('ordered tea.\nAnswer: tea');
        expect(record.items[0]?.judgeVerdict).toBe('yes');
        expect(record.items[0]?.correct).toBe(true);
        expect(JSON.stringify(replayMemoryLaneDispatch(record, longMemText))).toBe(JSON.stringify(record));
      },
    );
  });

  it('refuses limitations for an arm it does not know', () => {
    expect(() => dispatchLimitations('cortex-mystery')).toThrow('unknown memory arm: cortex-mystery');
  });
});


describe('embedding usage in the record', () => {
  it('records priced embedding usage, replays it and prints one embedding line', () => {
    const text = lmeFixture([lmeRow()]);
    const record = buildMemoryLaneDispatchRecord(
      specFor('longmemeval-s', text, {
        embedding: { model: 'embedding-3', calls: 3, inputs: 12, tokens: 12345 },
      }),
      text,
      [{ taskId: 'q-1', answer: turn('tea') }],
      'completed',
    );
    expect(record.embedding).toEqual({
      model: 'embedding-3',
      calls: 3,
      inputs: 12,
      tokens: 12345,
      cny: 0.0062,
      usd: 0.0009,
    });
    expect(record.verdicts.ceilingRespected).toBe(true);
    expect(JSON.stringify(replayMemoryLaneDispatch(record, text))).toBe(JSON.stringify(record));
    expect(memoryLaneDispatchLines(record)).toContain(
      '[memory-lane-dispatch] embedding model=embedding-3 calls=3 inputs=12 tokens=12345 usd=0.0009 cny=0.0062',
    );
    const plain = buildMemoryLaneDispatchRecord(
      specFor('longmemeval-s', text),
      text,
      [{ taskId: 'q-1', answer: turn('tea') }],
      'completed',
    );
    expect(plain).not.toHaveProperty('embedding');
    expect(memoryLaneDispatchLines(plain).some((line) => line.includes('embedding'))).toBe(false);
  });

  it('counts embedding CNY against the ceiling', () => {
    const text = lmeFixture([lmeRow()]);
    const record = buildMemoryLaneDispatchRecord(
      specFor('longmemeval-s', text, {
        ceiling: { calls: 24, cny: 0.001 },
        embedding: { model: 'embedding-3', calls: 1, inputs: 1, tokens: 10_000 },
      }),
      text,
      [
        {
          taskId: 'q-1',
          answer: turn('tea', { usage: { promptTokens: 0, cachedTokens: 0, completionTokens: 0 } }),
        },
      ],
      'completed',
    );
    expect(record.totals.cny).toBe(0);
    expect(record.embedding?.cny).toBe(0.005);
    expect(record.verdicts.ceilingRespected).toBe(false);
  });

  it('records a separate embedding ceiling and checks both caps independently', () => {
    const text = lmeFixture([lmeRow()]);
    const usage = { model: 'embedding-3', calls: 1, inputs: 1, tokens: 10_000 };
    const within = buildMemoryLaneDispatchRecord(
      specFor('longmemeval-s', text, {
        ceiling: { calls: 24, cny: 0.001, embeddingCny: 0.01 },
        embedding: usage,
      }),
      text,
      [
        {
          taskId: 'q-1',
          answer: turn('tea', { usage: { promptTokens: 0, cachedTokens: 0, completionTokens: 0 } }),
        },
      ],
      'completed',
    );
    expect(within.ceiling).toEqual({
      calls: 24,
      cny: 0.001,
      cnyPerUsd: CNY_PER_USD,
      embeddingCny: 0.01,
    });
    expect(within.verdicts.ceilingRespected).toBe(true);
    expect(JSON.stringify(replayMemoryLaneDispatch(within, text))).toBe(JSON.stringify(within));
    const exceeded = buildMemoryLaneDispatchRecord(
      specFor('longmemeval-s', text, {
        ceiling: { calls: 24, cny: 3, embeddingCny: 0.001 },
        embedding: usage,
      }),
      text,
      [
        {
          taskId: 'q-1',
          answer: turn('tea', { usage: { promptTokens: 0, cachedTokens: 0, completionTokens: 0 } }),
        },
      ],
      'completed',
    );
    expect(exceeded.verdicts.ceilingRespected).toBe(false);
    expect(() =>
      buildMemoryLaneDispatchRecord(
        specFor('longmemeval-s', text, { ceiling: { calls: 24, cny: 3, embeddingCny: 0 } }),
        text,
        [{ taskId: 'q-1', answer: turn('tea') }],
        'completed',
      ),
    ).toThrow('ceiling.embeddingCny must be a positive number');
    expect(() =>
      buildMemoryLaneDispatchRecord(
        specFor('longmemeval-s', text, { ceiling: { calls: 24, cny: 3, embeddingCny: Number.NaN } }),
        text,
        [{ taskId: 'q-1', answer: turn('tea') }],
        'completed',
      ),
    ).toThrow('ceiling.embeddingCny must be a positive number');
  });

  it('refuses malformed embedding usage', () => {
    const text = lmeFixture([lmeRow()]);
    const raw = [{ taskId: 'q-1', answer: turn('tea') }];
    const base = { model: 'embedding-3', calls: 1, inputs: 1, tokens: 1 };
    const cases: [Record<string, unknown>, string][] = [
      [{ ...base, model: ' ' }, 'embedding usage must name a model'],
      [{ ...base, calls: -1 }, 'embedding calls must be a non-negative integer'],
      [{ ...base, inputs: 1.5 }, 'embedding inputs must be a non-negative integer'],
      [{ ...base, tokens: -2 }, 'embedding tokens must be a non-negative integer'],
      [{ ...base, calls: 0 }, 'embedding usage with inputs or tokens needs at least one call'],
      [{ ...base, calls: 0, inputs: 0, tokens: 5 }, 'embedding usage with inputs or tokens needs at least one call'],
    ];
    for (const [embedding, message] of cases) {
      expect(() =>
        buildMemoryLaneDispatchRecord(
          specFor('longmemeval-s', text, { embedding: embedding as never }),
          text,
          raw,
          'completed',
        ),
      ).toThrow(message);
    }
  });

  it('reads the embedding accessor at the end of a live dispatch and omits it when absent', async () => {
    const text = lmeFixture([lmeRow()]);
    await withProvider(
      () => successBody('tea'),
      async (url) => {
        const record = await dispatchMemoryLane({
          lane: 'longmemeval-s',
          fixtureText: text,
          client: clientAt(url, OFF_PEAK),
          now: () => OFF_PEAK,
          model: 'deepseek-flash',
          judge: false,
          embedding: () => ({ model: 'embedding-3', calls: 2, inputs: 4, tokens: 5000 }),
        });
        expect(record.embedding).toMatchObject({ tokens: 5000, cny: 0.0025 });
        expect(record.verdicts.ceilingRespected).toBe(true);
      },
    );
    await withProvider(
      () => successBody('tea'),
      async (url) => {
        const record = await dispatchMemoryLane({
          lane: 'longmemeval-s',
          fixtureText: text,
          client: clientAt(url, OFF_PEAK),
          now: () => OFF_PEAK,
          model: 'deepseek-flash',
          judge: false,
        });
        expect(record).not.toHaveProperty('embedding');
      },
    );
  });
});

describe('concurrent memory-lane dispatch', () => {
  it('validates the pool width', () => {
    expect(checkedMemoryConcurrency(undefined)).toBe(1);
    expect(checkedMemoryConcurrency(3)).toBe(3);
    expect(() => checkedMemoryConcurrency(0)).toThrow('concurrency must be a positive integer');
    expect(() => checkedMemoryConcurrency(2.5)).toThrow('concurrency must be a positive integer');
  });

  it('matches the sequential record without a judge across pool widths', async () => {
    const text = lmeFixture([lmeRow(), lmeRow({ question_id: 'q-2', question: 'What did the user drink?' })]);
    const run = async (concurrency: number): Promise<string> => {
      let record: unknown;
      await withProvider(
        () => successBody('tea'),
        async (url) => {
          record = await dispatchMemoryLane({
            lane: 'longmemeval-s',
            fixtureText: text,
            client: clientAt(url, OFF_PEAK),
            now: () => OFF_PEAK,
            model: 'deepseek-flash',
            judge: false,
            ceiling: { calls: 10, cny: 3 },
            concurrency,
          });
        },
      );
      return JSON.stringify(record);
    };
    const sequential = await run(1);
    const concurrent = await run(2);
    expect(concurrent).toBe(sequential);
    expect(JSON.parse(concurrent).dispatched).toBe(2);
  });

  it('judges parsed answers in a concurrent wave and skips an unparsed one', async () => {
    const text = lmeFixture([lmeRow(), lmeRow({ question_id: 'q-2', question: 'What did the user drink?' })]);
    let record: unknown;
    await withProvider(
      (prompt) => {
        if (prompt.includes('Model Response:')) return successBody('yes');
        if (prompt.includes('drink')) return successBody('   ');
        return successBody('tea');
      },
      async (url) => {
        record = await dispatchMemoryLane({
          lane: 'longmemeval-s',
          fixtureText: text,
          client: clientAt(url, OFF_PEAK),
          now: () => OFF_PEAK,
          model: 'deepseek-flash',
          judge: true,
          ceiling: { calls: 10, cny: 3 },
          concurrency: 2,
        });
      },
    );
    const cast = record as {
      dispatched: number;
      totals: { judgeCorrect: number | null };
      verdicts: { judgeComplete: boolean; ceilingRespected: boolean };
      items: { judge?: unknown; parsed: boolean }[];
    };
    expect(cast.dispatched).toBe(2);
    expect(cast.items[0]!.parsed).toBe(true);
    expect(cast.items[0]!.judge).toBeDefined();
    expect(cast.items[1]!.parsed).toBe(false);
    expect(cast.items[1]!.judge).toBeUndefined();
    expect(cast.totals.judgeCorrect).toBe(1);
    expect(cast.verdicts.judgeComplete).toBe(true);
    expect(cast.verdicts.ceilingRespected).toBe(true);
  });

  it('stops a concurrent wave at the call and cost ceilings and records its prefix', async () => {
    const text = lmeFixture([lmeRow(), lmeRow({ question_id: 'q-2', question: 'What did the user drink?' })]);
    await withProvider(
      () => successBody('tea'),
      async (url) => {
        const callLimited = await dispatchMemoryLane({
          lane: 'longmemeval-s',
          fixtureText: text,
          client: clientAt(url, OFF_PEAK),
          now: () => OFF_PEAK,
          model: 'deepseek-flash',
          judge: false,
          ceiling: { calls: 1, cny: 3 },
          concurrency: 2,
        });
        expect(callLimited.stop).toBe('call-ceiling');
        expect(callLimited.dispatched).toBe(1);
      },
    );
    await withProvider(
      () => successBody('tea'),
      async (url) => {
        const tiny = await dispatchMemoryLane({
          lane: 'longmemeval-s',
          fixtureText: text,
          client: clientAt(url, OFF_PEAK),
          now: () => OFF_PEAK,
          model: 'deepseek-flash',
          judge: false,
          ceiling: { calls: 10, cny: 0.000001 },
          concurrency: 2,
        });
        expect(tiny.stop).toBe('cost-ceiling');
        expect(tiny.dispatched).toBe(0);
      },
    );
    const task = longMemEvalTasks(JSON.parse(text) as unknown)[0]!;
    const prompt = renderLongMemEvalPrompt(task, { rendered: '', ids: [] }, 'transcript', 'plain');
    const worst = worstCaseCallCny(prompt.length, MEMORY_LANE_ANSWER_MAX_TOKENS, 'deepseek-flash');
    await withProvider(
      () => successBody('tea'),
      async (url) => {
        const costLimited = await dispatchMemoryLane({
          lane: 'longmemeval-s',
          fixtureText: text,
          client: clientAt(url, OFF_PEAK),
          now: () => OFF_PEAK,
          model: 'deepseek-flash',
          judge: false,
          ceiling: { calls: 10, cny: worst * 1.5 },
          concurrency: 2,
        });
        expect(costLimited.stop).toBe('cost-ceiling');
        expect(costLimited.dispatched).toBe(1);
        expect(costLimited.verdicts.ceilingRespected).toBe(true);
      },
    );
  });

  it('records the completed prefix when a concurrent answer is refused by the client budget', async () => {
    const text = lmeFixture([lmeRow(), lmeRow({ question_id: 'q-2', question: 'What did the user drink?' })]);
    await withProvider(
      () => successBody('tea'),
      async (url) => {
        const record = await dispatchMemoryLane({
          lane: 'longmemeval-s',
          fixtureText: text,
          client: clientAt(url, OFF_PEAK, { maxCalls: 1 }),
          now: () => OFF_PEAK,
          model: 'deepseek-flash',
          judge: false,
          ceiling: { calls: 10, cny: 3 },
          concurrency: 2,
        });
        expect(record.stop).toBe('call-ceiling');
        expect(record.dispatched).toBe(1);
        expect(record.items[0]!.id).toBe('q-1');
      },
    );
  });

  it('keeps an answer-only item when the concurrent judge call is refused', async () => {
    const text = lmeFixture([lmeRow()]);
    await withProvider(
      (prompt) => successBody(prompt.includes('Model Response:') ? 'yes' : 'tea'),
      async (url) => {
        const record = await dispatchMemoryLane({
          lane: 'longmemeval-s',
          fixtureText: text,
          client: clientAt(url, OFF_PEAK, { maxCalls: 1 }),
          now: () => OFF_PEAK,
          model: 'deepseek-flash',
          judge: true,
          ceiling: { calls: 10, cny: 3 },
          concurrency: 2,
        });
        expect(record.stop).toBe('call-ceiling');
        expect(record.dispatched).toBe(1);
        expect(record.items[0]!.judge).toBeUndefined();
        expect(record.verdicts.judgeComplete).toBe(false);
      },
    );
  });

  it('refuses a concurrent judge prompt that outgrows its reservation', async () => {
    const text = lmeFixture([lmeRow()]);
    await withProvider(
      () => successBody('x'.repeat(66_000)),
      async (url) => {
        await expect(
          dispatchMemoryLane({
            lane: 'longmemeval-s',
            fixtureText: text,
            client: clientAt(url, OFF_PEAK),
            now: () => OFF_PEAK,
            model: 'deepseek-flash',
            judge: true,
            ceiling: { calls: 10, cny: 3 },
            concurrency: 2,
          }),
        ).rejects.toThrow('judge prompt exceeds the reserved bound');
      },
    );
  });

  it('carries a memory pack through a concurrent wave and replays it', async () => {
    const text = lmeFixture([
      lmeRow(),
      lmeRow({ question_id: 'q-2', question: 'What did the user drink?' }),
    ]);
    const pack = {
      rendered: '- [2023/05/20 (Sat) 18:06] (s1) user: I ordered tea.',
      ids: ['q-1#m0000'],
    };
    const arm = {
      name: 'cortex-notes',
      evidence: 'memory-only' as const,
      packFor: async () => pack,
    };
    await withProvider(
      () => successBody('tea'),
      async (url) => {
        const record = await dispatchMemoryLane({
          lane: 'longmemeval-s',
          fixtureText: text,
          client: clientAt(url, OFF_PEAK),
          now: () => OFF_PEAK,
          model: 'deepseek-flash',
          judge: false,
          ceiling: { calls: 10, cny: 3 },
          concurrency: 2,
          arm,
        });
        expect(record.dispatched).toBe(2);
        expect(record.items.map((item) => item.pack)).toEqual([pack, pack]);
        expect(record.items.every((item) => item.correct)).toBe(true);
        expect(JSON.stringify(replayMemoryLaneDispatch(record, text))).toBe(JSON.stringify(record));
      },
    );
  });
});
