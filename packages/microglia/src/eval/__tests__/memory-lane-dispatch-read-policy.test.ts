import { createHash } from 'node:crypto';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { describe, expect, it } from 'vitest';
import {
  DISPATCH_ARM_EMPTY,
  MEMORY_LANE_ANSWER_MAX_TOKENS,
  MEMORY_LANE_READ_MAX_TOKENS,
  READ_POLICIES,
  buildMemoryLaneDispatchRecord,
  checkedReadPolicy,
  dispatchLimitations,
  dispatchMemoryLane,
  memoryLaneDispatchLines,
  readPolicyOf,
  replayMemoryLaneDispatch,
  worstCaseCallCny,
  type DispatchSpec,
  type DispatchTurnInput,
  type RawDispatchItem,
} from '../memory-lane-dispatch.js';
import { locomoTasks, renderLocomoPrompt } from '../memory-lane-adapters.js';
import {
  buildPremiseCheckPrompt,
  buildPremiseRescuePrompt,
  selectPremiseCheckEvidence,
  selectPremiseRescueEvidence,
} from '../../memory/premise-rescue.js';
import { locomoPackTurns } from '../memory-locomo-premise-gate.js';
import { LlmClient } from '../model-client.js';

const STAGED_ARM = 'cortex-notes-window-stem-time';
const SPEAKERS = ['Ann', 'Bob'] as const;
const PACK_TEXT = [
  '[D1:1 @ 2023-05-01] Bob: I ran the charity race and trained hard',
  '[D1:2 @ 2023-05-01] Ann: I felt proud after the charity race',
  '[D1:3 @ 2023-05-02] Bob: I finished the marathon before noon',
  '[D1:4 @ 2023-05-02] Ann: I felt proud after the marathon',
  '[D1:5 @ 2023-05-03] Bob: I played the piano recital in May',
  '[D1:6 @ 2023-05-03] Ann: I practiced the piano recital often',
  '[D1:7 @ 2023-05-04] Ann: I baked a cake yesterday',
].join('\n');
const PACK = { rendered: PACK_TEXT, ids: ['D1:1', 'D1:2', 'D1:3', 'D1:4', 'D1:5', 'D1:6', 'D1:7'] };

function sha256(text: string): string {
  return createHash('sha256').update(text, 'utf8').digest('hex');
}

function stagedFixture(): string {
  return JSON.stringify([
    {
      sample_id: 'conv-1',
      conversation: {
        speaker_a: 'Ann',
        speaker_b: 'Bob',
        session_1_date_time: '1:00 pm on 1 May, 2023',
        session_1: [
          { speaker: 'Bob', dia_id: 'D1:1', text: 'I ran the charity race and trained hard' },
          { speaker: 'Ann', dia_id: 'D1:2', text: 'I felt proud after the charity race' },
          { speaker: 'Bob', dia_id: 'D1:3', text: 'I finished the marathon before noon' },
          { speaker: 'Ann', dia_id: 'D1:4', text: 'I felt proud after the marathon' },
          { speaker: 'Bob', dia_id: 'D1:5', text: 'I played the piano recital in May' },
          { speaker: 'Ann', dia_id: 'D1:6', text: 'I practiced the piano recital often' },
          { speaker: 'Ann', dia_id: 'D1:7', text: 'I baked a cake yesterday' },
        ],
      },
      qa: [
        {
          question: 'What did Ann realize about the charity race?',
          category: 3,
          answer: 'proud',
          evidence: ['D1:2'],
        },
        {
          question: 'What did Ann bake yesterday?',
          category: 3,
          answer: 'cake',
          evidence: ['D1:7'],
        },
        {
          question: 'What did Ann realize about the marathon?',
          category: 3,
          answer: 'proud',
          evidence: ['D1:4'],
        },
        {
          question: 'What did Ann realize about the piano recital?',
          category: 5,
          evidence: ['D1:6'],
          adversarial_answer: 'blue',
        },
        {
          question: 'What did Ann say about the charity race?',
          category: 3,
          answer: 'proud',
          evidence: ['D1:2'],
        },
        {
          question: 'What did Ann say about the marathon?',
          category: 3,
          answer: 'proud',
          evidence: ['D1:4'],
        },
      ],
    },
  ]);
}

const FIXTURE = stagedFixture();
const FIXTURE_TEXT = FIXTURE;
const PEAK = new Date(Date.UTC(2026, 0, 5, 2, 0, 0));
const OFF_PEAK = new Date(Date.UTC(2026, 0, 3, 2, 0, 0));

function turn(reply: string, overrides: Partial<DispatchTurnInput> = {}): DispatchTurnInput {
  return {
    reply,
    usage: { promptTokens: 1000, cachedTokens: 100, completionTokens: 500 },
    band: 'off_peak',
    calls: 1,
    ...overrides,
  };
}

function specFor(overrides: Partial<DispatchSpec> = {}): DispatchSpec {
  return {
    lane: 'locomo10',
    arm: STAGED_ARM,
    model: 'deepseek-flash',
    judge: false,
    ceiling: { calls: 24, cny: 3 },
    fixtureSha256: sha256(FIXTURE_TEXT),
    readPolicy: 'premise-rescue',
    ...overrides,
  };
}

function rawItem(index: number, answer: string, extra: Partial<RawDispatchItem> = {}): RawDispatchItem {
  return {
    taskId: `conv-1:q${String(index)}`,
    answer: turn(answer),
    pack: PACK,
    ...extra,
  };
}

describe('staged premise-rescue read policy records', () => {
  it('exposes the registered policy values and selectors', () => {
    expect(READ_POLICIES).toEqual(['premise-rescue']);
    expect(checkedReadPolicy(undefined)).toBeUndefined();
    expect(checkedReadPolicy('premise-rescue')).toBe('premise-rescue');
    expect(() => checkedReadPolicy('other' as never)).toThrow('unknown read policy: other');
    expect(readPolicyOf('')).toBeUndefined();
    expect(readPolicyOf('  none ')).toBeUndefined();
    expect(readPolicyOf('premise-rescue')).toBe('premise-rescue');
    expect(() => readPolicyOf('other')).toThrow('unknown read policy: other');
    expect(MEMORY_LANE_READ_MAX_TOKENS).toBe(16);
  });

  it('applies both stages and scores released, abstained and incomplete rows', () => {
    const record = buildMemoryLaneDispatchRecord(
      specFor(),
      FIXTURE_TEXT,
      [
        rawItem(0, 'proud', { check: turn('SUPPORTED') }),
        rawItem(1, 'cake'),
        rawItem(2, 'proud', { check: turn('UNSUPPORTED'), rescueTurn: turn('SUPPORTED') }),
        rawItem(3, 'blue', { check: turn('UNSUPPORTED'), rescueTurn: turn('not sure') }),
        rawItem(4, 'proud', { check: turn('maybe supported') }),
        rawItem(5, 'proud', { check: turn('UNSUPPORTED'), rescueTurn: turn('UNSUPPORTED') }),
      ],
      'completed',
    );
    expect(record.readPolicy).toBe('premise-rescue');
    expect(record.items).toHaveLength(6);
    const turns = locomoPackTurns(PACK_TEXT);
    const question = 'What did Ann realize about the charity race?';
    const checkPrompt = buildPremiseCheckPrompt(question, selectPremiseCheckEvidence(turns, question, SPEAKERS));
    const marathon = 'What did Ann realize about the marathon?';
    const rescuePrompt = buildPremiseRescuePrompt(
      marathon,
      selectPremiseRescueEvidence(turns, marathon, SPEAKERS),
      SPEAKERS,
    );
    expect(record.items[0]?.rescue).toEqual({
      check: {
        reply: 'SUPPORTED',
        usage: { promptTokens: 1000, cachedTokens: 100, completionTokens: 500 },
        band: 'off_peak',
        calls: 1,
        promptSha256: sha256(checkPrompt),
        label: 'supported',
      },
      outcome: 'outside',
    });
    expect(record.items[1]?.rescue).toBeUndefined();
    expect(record.items[1]?.correct).toBe(true);
    expect(record.items[2]?.rescue?.outcome).toBe('released');
    expect(record.items[2]?.rescue?.rescue?.label).toBe('supported');
    expect(record.items[2]?.rescue?.rescue?.promptSha256).toBe(sha256(rescuePrompt));
    expect(record.items[2]?.correct).toBe(true);
    expect(record.items[3]?.rescue?.outcome).toBe('abstained');
    expect(record.items[3]?.rescue?.rescue?.label).toBe('unparsed');
    expect(record.items[3]?.metric).toBe(1);
    expect(record.items[3]?.correct).toBe(true);
    expect(record.items[4]?.rescue?.check?.label).toBe('unparsed');
    expect(record.items[4]?.rescue?.outcome).toBe('outside');
    expect(record.items[4]?.correct).toBe(true);
    expect(record.items[5]?.rescue?.outcome).toBe('abstained');
    expect(record.items[5]?.rescue?.rescue?.label).toBe('unsupported');
    expect(record.items[5]?.metric).toBe(0);
    expect(record.items[5]?.correct).toBe(false);
    expect(record.totals.answered).toBe(6);
    expect(record.totals.correct).toBe(5);
    expect(record.totals.accuracy).toBe(0.8333);
    expect(record.totals.metricMean).toBe(0.8333);
    expect(record.totals.calls).toBe(14);
    expect(record.totals.readPolicy).toEqual({
      flagged: 5,
      checkSupported: 1,
      checkUnsupported: 3,
      checkUnparsed: 1,
      rescueSupported: 1,
      rescueUnsupported: 1,
      rescueUnparsed: 1,
      released: 1,
      abstained: 2,
      incomplete: 0,
    });
    expect(record.verdicts.readPolicyComplete).toBe(true);
    expect(record.limitations).toContain(
      'the premise-rescue read policy adds up to two 16-token check calls on deterministically flagged LoCoMo rows and scores an abstained row as correct only in category 5, matching the R404/R412 counterfactual',
    );
    expect(JSON.stringify(replayMemoryLaneDispatch(record, FIXTURE_TEXT))).toBe(JSON.stringify(record));
  });

  it('accepts an incomplete stage only at the ceiling-stopped tail and refuses malformed stage shapes', () => {
    const noCheck = buildMemoryLaneDispatchRecord(
      specFor(),
      FIXTURE_TEXT,
      [rawItem(0, 'proud')],
      'call-ceiling',
    );
    expect(noCheck.items[0]?.rescue).toEqual({ outcome: 'incomplete' });
    expect(noCheck.totals.readPolicy).toEqual({
      flagged: 1,
      checkSupported: 0,
      checkUnsupported: 0,
      checkUnparsed: 0,
      rescueSupported: 0,
      rescueUnsupported: 0,
      rescueUnparsed: 0,
      released: 0,
      abstained: 0,
      incomplete: 1,
    });
    expect(noCheck.verdicts.readPolicyComplete).toBe(false);
    expect(JSON.stringify(replayMemoryLaneDispatch(noCheck, FIXTURE_TEXT))).toBe(JSON.stringify(noCheck));

    const noRescue = buildMemoryLaneDispatchRecord(
      specFor(),
      FIXTURE_TEXT,
      [rawItem(0, 'proud', { check: turn('UNSUPPORTED') })],
      'cost-ceiling',
    );
    expect(noRescue.items[0]?.rescue?.check?.label).toBe('unsupported');
    expect(noRescue.items[0]?.rescue?.outcome).toBe('incomplete');
    expect(noRescue.verdicts.readPolicyComplete).toBe(false);
    expect(JSON.stringify(replayMemoryLaneDispatch(noRescue, FIXTURE_TEXT))).toBe(JSON.stringify(noRescue));

    expect(() =>
      buildMemoryLaneDispatchRecord(specFor(), FIXTURE_TEXT, [rawItem(0, 'proud')], 'completed'),
    ).toThrow('conv-1:q0: premise check turn missing');
    expect(() =>
      buildMemoryLaneDispatchRecord(
        specFor(),
        FIXTURE_TEXT,
        [rawItem(0, 'proud', { check: turn('UNSUPPORTED') })],
        'completed',
      ),
    ).toThrow('conv-1:q0: rescue turn missing');
    expect(() =>
      buildMemoryLaneDispatchRecord(
        specFor(),
        FIXTURE_TEXT,
        [rawItem(0, 'proud', { check: turn('SUPPORTED'), rescueTurn: turn('SUPPORTED') })],
        'completed',
      ),
    ).toThrow('a rescue turn was recorded for a check that did not abstain');
    const unflagged = specFor({ offset: 1, limit: 1 });
    expect(() =>
      buildMemoryLaneDispatchRecord(
        unflagged,
        FIXTURE_TEXT,
        [rawItem(1, 'cake', { check: turn('SUPPORTED') })],
        'completed',
      ),
    ).toThrow('a rescue stage was recorded for an unflagged row');
    expect(() =>
      buildMemoryLaneDispatchRecord(
        unflagged,
        FIXTURE_TEXT,
        [rawItem(1, 'cake', { rescueTurn: turn('SUPPORTED') })],
        'completed',
      ),
    ).toThrow('a rescue stage was recorded for an unflagged row');
    expect(() =>
      buildMemoryLaneDispatchRecord(
        specFor({ readPolicy: undefined }),
        FIXTURE_TEXT,
        [rawItem(0, 'proud', { check: turn('SUPPORTED') })],
        'completed',
      ),
    ).toThrow('a rescue stage was recorded for a run without a read policy');
    expect(() =>
      buildMemoryLaneDispatchRecord(
        specFor({ readPolicy: undefined }),
        FIXTURE_TEXT,
        [rawItem(0, 'proud', { rescueTurn: turn('SUPPORTED') })],
        'completed',
      ),
    ).toThrow('a rescue stage was recorded for a run without a read policy');
  });

  it('treats an empty memory arm as an unflagged zero-stage read policy run', () => {
    const record = buildMemoryLaneDispatchRecord(
      specFor({ arm: DISPATCH_ARM_EMPTY }),
      FIXTURE_TEXT,
      [{ taskId: 'conv-1:q0', answer: turn('proud') }],
      'completed',
    );
    expect(record.readPolicy).toBe('premise-rescue');
    expect(record.items[0]?.rescue).toBeUndefined();
    expect(record.totals.readPolicy?.flagged).toBe(0);
    expect(record.verdicts.readPolicyComplete).toBe(true);
    expect(dispatchLimitations(DISPATCH_ARM_EMPTY, false, 'premise-rescue')).toContain(
      'the premise-rescue read policy adds up to two 16-token check calls on deterministically flagged LoCoMo rows and scores an abstained row as correct only in category 5, matching the R404/R412 counterfactual',
    );
    expect(dispatchLimitations(DISPATCH_ARM_EMPTY)).not.toContain(
      'the premise-rescue read policy adds up to two 16-token check calls on deterministically flagged LoCoMo rows and scores an abstained row as correct only in category 5, matching the R404/R412 counterfactual',
    );
    expect(JSON.stringify(replayMemoryLaneDispatch(record, FIXTURE_TEXT))).toBe(JSON.stringify(record));
  });

  it('refuses policies on the wrong lane, with a judge, or as an unknown string', () => {
    const lme = JSON.stringify([
      {
        question_id: 'q',
        question_type: 'single-session-user',
        question: 'q',
        answer: 'a',
        question_date: 'd',
        haystack_dates: [],
        haystack_session_ids: [],
        haystack_sessions: [],
        answer_session_ids: [],
      },
    ]);
    expect(() =>
      buildMemoryLaneDispatchRecord(
        {
          lane: 'longmemeval-s',
          arm: DISPATCH_ARM_EMPTY,
          model: 'deepseek-flash',
          judge: false,
          ceiling: { calls: 2, cny: 1 },
          fixtureSha256: sha256(lme),
          readPolicy: 'premise-rescue',
        },
        lme,
        [],
        'completed',
      ),
    ).toThrow('readPolicy is only defined for locomo10');
    expect(() =>
      buildMemoryLaneDispatchRecord(specFor({ judge: true }), FIXTURE_TEXT, [], 'completed'),
    ).toThrow('readPolicy is not defined with judge');
    expect(() =>
      buildMemoryLaneDispatchRecord(
        specFor({ readPolicy: undefined, judge: true }),
        FIXTURE_TEXT,
        [],
        'completed',
      ),
    ).toThrow('judge is only defined for longmemeval-s');
    expect(() =>
      buildMemoryLaneDispatchRecord(
        specFor({ readPolicy: 'bogus' as never }),
        FIXTURE_TEXT,
        [],
        'completed',
      ),
    ).toThrow('unknown read policy: bogus');
  });
});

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

function clientAt(url: string, at: Date, maxCalls = 100): LlmClient {
  return new LlmClient({
    apiKey: 'test-key',
    model: 'deepseek-flash',
    maxCalls,
    endpoint: url,
    now: () => at,
    sleep: async () => undefined,
    random: () => 0,
  });
}

function stagedArm(): {
  readonly name: string;
  packFor: () => Promise<typeof PACK>;
} {
  return { name: STAGED_ARM, packFor: async () => PACK };
}

function stagedHandler(prompt: string): ProviderReply {
  const asked = /\nQuestion: ([^\n]+)/.exec(prompt)?.[1] ?? prompt;
  if (prompt.startsWith('You verify the premise')) {
    return successBody(asked.includes('charity race') ? 'SUPPORTED' : 'UNSUPPORTED');
  }
  if (prompt.startsWith('You check whether remembered')) {
    return successBody(asked.includes('marathon') ? 'SUPPORTED' : 'UNSUPPORTED');
  }
  if (asked.includes('bake')) return successBody('cake');
  return successBody('proud');
}

describe('paid dispatch over a loopback provider with the staged read policy', () => {
  it('runs both stages in order and replays the record byte for byte', async () => {
    await withProvider(stagedHandler, async (url, requests, prompts) => {
      const record = await dispatchMemoryLane({
        lane: 'locomo10',
        fixtureText: FIXTURE_TEXT,
        client: clientAt(url, OFF_PEAK),
        now: () => OFF_PEAK,
        model: 'deepseek-flash',
        judge: false,
        ceiling: { calls: 24, cny: 3 },
        limit: 6,
        arm: stagedArm(),
        readPolicy: 'premise-rescue',
      });
      expect(requests).toHaveLength(14);
      expect(prompts.filter((prompt) => prompt.startsWith('You verify the premise'))).toHaveLength(5);
      expect(prompts.filter((prompt) => prompt.startsWith('You check whether remembered'))).toHaveLength(3);
      for (const [index, request] of requests.entries()) {
        const prompt = prompts[index] ?? '';
        const stage = prompt.startsWith('You verify the premise') || prompt.startsWith('You check whether remembered');
        expect(request.thinking).toEqual(stage ? { type: 'disabled' } : undefined);
      }
      expect(record.stop).toBe('completed');
      expect(record.dispatched).toBe(6);
      expect(record.readPolicy).toBe('premise-rescue');
      expect(record.totals.calls).toBe(14);
      expect(record.totals.correct).toBe(6);
      expect(record.totals.accuracy).toBe(1);
      expect(record.totals.metricMean).toBe(1);
      expect(record.items.map((item) => item.rescue?.outcome)).toEqual([
        'outside',
        undefined,
        'released',
        'abstained',
        'outside',
        'released',
      ]);
      expect(record.items[0]?.rescue?.check?.label).toBe('supported');
      expect(record.items[2]?.rescue?.rescue?.label).toBe('supported');
      expect(record.items[3]?.rescue?.rescue?.label).toBe('unsupported');
      expect(record.items[3]?.metric).toBe(1);
      expect(record.totals.readPolicy).toEqual({
        flagged: 5,
        checkSupported: 2,
        checkUnsupported: 3,
        checkUnparsed: 0,
        rescueSupported: 2,
        rescueUnsupported: 1,
        rescueUnparsed: 0,
        released: 2,
        abstained: 1,
        incomplete: 0,
      });
      expect(record.verdicts.readPolicyComplete).toBe(true);
      expect(JSON.stringify(replayMemoryLaneDispatch(record, FIXTURE_TEXT))).toBe(JSON.stringify(record));
      const lines = memoryLaneDispatchLines(record);
      expect(lines).toHaveLength(8);
      expect(lines[6]).toContain('readPolicy name=premise-rescue flagged=5');
      expect(lines[7]).toContain('readPolicyComplete=true');
    });
  });

  it('refuses a stage when the attempt ceiling is already spent', async () => {
    await withProvider(stagedHandler, async (url, requests) => {
      const record = await dispatchMemoryLane({
        lane: 'locomo10',
        fixtureText: FIXTURE_TEXT,
        client: clientAt(url, OFF_PEAK),
        now: () => OFF_PEAK,
        model: 'deepseek-flash',
        judge: false,
        ceiling: { calls: 1, cny: 3 },
        limit: 1,
        arm: stagedArm(),
        readPolicy: 'premise-rescue',
      });
      expect(requests).toHaveLength(1);
      expect(record.stop).toBe('call-ceiling');
      expect(record.items[0]?.rescue).toEqual({ outcome: 'incomplete' });
      expect(record.verdicts.readPolicyComplete).toBe(false);
      expect(JSON.stringify(replayMemoryLaneDispatch(record, FIXTURE_TEXT))).toBe(JSON.stringify(record));
    });
  });

  it('keeps the answer when the client refuses the check call at its own budget', async () => {
    await withProvider(stagedHandler, async (url, requests) => {
      const record = await dispatchMemoryLane({
        lane: 'locomo10',
        fixtureText: FIXTURE_TEXT,
        client: clientAt(url, OFF_PEAK, 1),
        now: () => OFF_PEAK,
        model: 'deepseek-flash',
        judge: false,
        ceiling: { calls: 10, cny: 3 },
        limit: 1,
        arm: stagedArm(),
        readPolicy: 'premise-rescue',
      });
      expect(requests).toHaveLength(1);
      expect(record.stop).toBe('call-ceiling');
      expect(record.items[0]?.rescue).toEqual({ outcome: 'incomplete' });
    });
  });

  it('stops on the cost ceiling before the check when the answer bill crosses it', async () => {
    const task = locomoTasks(JSON.parse(FIXTURE_TEXT) as unknown)[0]!;
    const answerPrompt = renderLocomoPrompt(task, PACK, 'transcript', 'plain');
    const ceilingCny = worstCaseCallCny(answerPrompt.length, MEMORY_LANE_ANSWER_MAX_TOKENS, 'deepseek-flash');
    await withProvider(
      () =>
        successBody('proud', {
          prompt_tokens: 2_000_000,
          prompt_cache_hit_tokens: 0,
          completion_tokens: 500,
          total_tokens: 2_000_500,
        }),
      async (url, requests) => {
        const record = await dispatchMemoryLane({
          lane: 'locomo10',
          fixtureText: FIXTURE_TEXT,
          client: clientAt(url, OFF_PEAK),
          now: () => OFF_PEAK,
          model: 'deepseek-flash',
          judge: false,
          ceiling: { calls: 10, cny: ceilingCny },
          limit: 1,
          arm: stagedArm(),
          readPolicy: 'premise-rescue',
        });
        expect(requests).toHaveLength(1);
        expect(record.stop).toBe('cost-ceiling');
        expect(record.items[0]?.rescue).toEqual({ outcome: 'incomplete' });
        expect(record.verdicts.ceilingRespected).toBe(false);
      },
    );
  });

  it('refuses the rescue call at the attempt ceiling after an unsupported check', async () => {
    await withProvider(stagedHandler, async (url, requests) => {
      const record = await dispatchMemoryLane({
        lane: 'locomo10',
        fixtureText: FIXTURE_TEXT,
        client: clientAt(url, OFF_PEAK),
        now: () => OFF_PEAK,
        model: 'deepseek-flash',
        judge: false,
        ceiling: { calls: 2, cny: 3 },
        limit: 1,
        offset: 2,
        arm: stagedArm(),
        readPolicy: 'premise-rescue',
      });
      expect(requests).toHaveLength(2);
      expect(record.stop).toBe('call-ceiling');
      expect(record.items[0]?.rescue?.check?.label).toBe('unsupported');
      expect(record.items[0]?.rescue?.rescue).toBeUndefined();
      expect(record.items[0]?.rescue?.outcome).toBe('incomplete');
      expect(record.totals.readPolicy?.incomplete).toBe(1);
      expect(JSON.stringify(replayMemoryLaneDispatch(record, FIXTURE_TEXT))).toBe(JSON.stringify(record));
    });
  });

  it('stops on the cost ceiling before the rescue when the check bill crosses it', async () => {
    const tasks = locomoTasks(JSON.parse(FIXTURE_TEXT) as unknown);
    const task = tasks[2]!;
    const answerWorst = worstCaseCallCny(
      renderLocomoPrompt(task, PACK, 'transcript', 'plain').length,
      MEMORY_LANE_ANSWER_MAX_TOKENS,
      'deepseek-flash',
    );
    const checkPrompt = buildPremiseCheckPrompt(
      task.question,
      selectPremiseCheckEvidence(locomoPackTurns(PACK_TEXT), task.question, SPEAKERS),
    );
    const checkWorst = worstCaseCallCny(checkPrompt.length, MEMORY_LANE_READ_MAX_TOKENS, 'deepseek-flash');
    await withProvider(
      (prompt) =>
        prompt.startsWith('You verify the premise')
          ? successBody('UNSUPPORTED', {
              prompt_tokens: 2_000_000,
              prompt_cache_hit_tokens: 0,
              completion_tokens: 2,
              total_tokens: 2_000_002,
            })
          : successBody('proud'),
      async (url, requests) => {
        const record = await dispatchMemoryLane({
          lane: 'locomo10',
          fixtureText: FIXTURE_TEXT,
          client: clientAt(url, OFF_PEAK),
          now: () => OFF_PEAK,
          model: 'deepseek-flash',
          judge: false,
          ceiling: { calls: 10, cny: answerWorst + checkWorst + 0.001 },
          limit: 1,
          offset: 2,
          arm: stagedArm(),
          readPolicy: 'premise-rescue',
        });
        expect(requests).toHaveLength(2);
        expect(record.stop).toBe('cost-ceiling');
        expect(record.items[0]?.rescue?.check?.label).toBe('unsupported');
        expect(record.items[0]?.rescue?.outcome).toBe('incomplete');
      },
    );
  });

  it('keeps the check when the client refuses the rescue call at its own budget', async () => {
    await withProvider(stagedHandler, async (url, requests) => {
      const record = await dispatchMemoryLane({
        lane: 'locomo10',
        fixtureText: FIXTURE_TEXT,
        client: clientAt(url, OFF_PEAK, 2),
        now: () => OFF_PEAK,
        model: 'deepseek-flash',
        judge: false,
        ceiling: { calls: 10, cny: 3 },
        limit: 1,
        offset: 2,
        arm: stagedArm(),
        readPolicy: 'premise-rescue',
      });
      expect(requests).toHaveLength(2);
      expect(record.stop).toBe('call-ceiling');
      expect(record.items[0]?.rescue?.check?.label).toBe('unsupported');
      expect(record.items[0]?.rescue?.outcome).toBe('incomplete');
    });
  });

  it('refuses unsupported policy combinations before any call', async () => {
    await withProvider(stagedHandler, async (url) => {
      const base = {
        lane: 'longmemeval-s' as const,
        fixtureText: '[]',
        client: clientAt(url, OFF_PEAK),
        now: () => OFF_PEAK,
        model: 'deepseek-flash',
        judge: false,
        ceiling: { calls: 4, cny: 1 },
        readPolicy: 'premise-rescue' as const,
      };
      await expect(dispatchMemoryLane(base)).rejects.toThrow('readPolicy is only defined for locomo10');
      await expect(
        dispatchMemoryLane({
          ...base,
          lane: 'locomo10',
          fixtureText: FIXTURE_TEXT,
          judge: true,
        }),
      ).rejects.toThrow('readPolicy is not defined with judge');
      await expect(
        dispatchMemoryLane({
          ...base,
          lane: 'locomo10',
          fixtureText: FIXTURE_TEXT,
          judge: false,
          concurrency: 2,
        }),
      ).rejects.toThrow('readPolicy requires concurrency 1');
    });
  });
});
