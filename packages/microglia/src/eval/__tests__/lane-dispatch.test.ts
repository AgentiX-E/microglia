import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  LANE_DISPATCH_CALL_CEILING,
  LANE_DISPATCH_COST_CEILING_CNY,
  LANE_DISPATCH_LANES,
  LANE_DISPATCH_METRIC,
  LANE_DISPATCH_SCHEMA,
  buildLaneDispatchRecord,
  checkedConcurrency,
  dispatchLane,
  laneDispatchLaneOf,
  laneDispatchLimitations,
  laneDispatchLines,
  replayLaneDispatch,
  turnFromReply,
  type LaneDispatchLane,
  type LaneDispatchRecord,
  type LaneDispatchSpec,
  type RawLaneDispatchItem,
} from '../lane-dispatch.js';
import { DISPATCH_ARM_EMPTY, pricedDispatchModel, worstCaseCallCny } from '../memory-lane-dispatch.js';
import { judgeBenchTasks, rmBenchOrientation, rmBenchTasks } from '../judge-lane-adapters.js';
import { sweBenchProTasks, tau2InteractiveTasks } from '../agent-lane-adapters.js';
import { LlmClient } from '../model-client.js';

const FIXTURE_DIR = resolve(__dirname, '../../../../../eval/fixtures/lanes');
const FIXTURES: Readonly<Record<LaneDispatchLane, string>> = {
  judgebench: readFileSync(resolve(FIXTURE_DIR, 'judgebench-sample.json'), 'utf8'),
  'rm-bench': readFileSync(resolve(FIXTURE_DIR, 'rm-bench-sample.json'), 'utf8'),
  'swe-bench-pro-v2': readFileSync(resolve(FIXTURE_DIR, 'swebench-pro-v2-sample.json'), 'utf8'),
  'tau2-interactive': readFileSync(resolve(FIXTURE_DIR, 'tau2-interactive-sample.json'), 'utf8'),
};

const PEAK = new Date(Date.UTC(2026, 0, 5, 2, 0, 0));
const OFF_PEAK = new Date(Date.UTC(2026, 0, 3, 2, 0, 0));
const TURN_USAGE = { promptTokens: 1000, cachedTokens: 100, completionTokens: 500 } as const;

function sha(text: string): string {
  return createHash('sha256').update(text, 'utf8').digest('hex');
}

function specFor(lane: LaneDispatchLane, overrides: Partial<LaneDispatchSpec> = {}): LaneDispatchSpec {
  return {
    lane,
    arm: DISPATCH_ARM_EMPTY,
    model: 'deepseek-flash',
    ceiling: { calls: 120, cny: 3 },
    fixtureSha256: sha(FIXTURES[lane]),
    ...overrides,
  };
}

function raw(taskId: string, reply: string, band: 'peak' | 'off_peak' = 'off_peak'): RawLaneDispatchItem {
  return { taskId, answer: { reply, usage: { ...TURN_USAGE }, band, calls: 1 } };
}

type ProviderRequest = { messages: { content: string }[] };
type ProviderReply = { status?: number; body: Record<string, unknown> };

async function withProvider(
  handler: (prompt: string, index: number) => ProviderReply,
  run: (url: string) => Promise<void>,
): Promise<void> {
  const server = createServer((req, res) => {
    let body = '';
    req.on('data', (chunk: Buffer) => {
      body += String(chunk);
    });
    req.on('end', () => {
      const parsed = JSON.parse(body) as ProviderRequest;
      const prompt = parsed.messages[0]?.content ?? '';
      const reply = handler(prompt, sent);
      sent += 1;
      res.writeHead(reply.status ?? 200, { 'content-type': 'application/json' });
      res.end(JSON.stringify(reply.body));
    });
  });
  let sent = 0;
  await new Promise<void>((done) => {
    server.listen(0, '127.0.0.1', () => done());
  });
  const port = (server.address() as AddressInfo).port;
  try {
    await run(`http://127.0.0.1:${String(port)}/chat/completions`);
  } finally {
    await new Promise<void>((done) => {
      server.close(() => done());
    });
  }
}

function successBody(content: string, usage: Record<string, number> | null = null): ProviderReply {
  return {
    body: {
      choices: [{ message: { content } }],
      usage: usage ?? {
        prompt_tokens: 1000,
        prompt_cache_hit_tokens: 100,
        completion_tokens: 500,
        total_tokens: 1500,
      },
    },
  };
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

const VALID_PATCH = 'diff --git a/a.ts b/a.ts\n--- a/a.ts\n+++ b/a.ts\n@@ -1,1 +1,1 @@\n-x\n+y\n';

function goldReply(lane: LaneDispatchLane, index: number): string {
  switch (lane) {
    case 'judgebench': {
      const task = judgeBenchTasks(JSON.parse(FIXTURES.judgebench) as unknown)[index]!;
      return task.better === 'A' ? 'Output (a)' : 'Output (b)';
    }
    case 'rm-bench': {
      const task = rmBenchTasks(JSON.parse(FIXTURES['rm-bench']) as unknown)[index]!;
      return rmBenchOrientation(task) === 'chosen-first' ? '\\boxed{A>B}' : '\\boxed{B>A}';
    }
    case 'swe-bench-pro-v2':
      return VALID_PATCH;
    case 'tau2-interactive': {
      const task = tau2InteractiveTasks(JSON.parse(FIXTURES['tau2-interactive']) as unknown)[index]!;
      return task.actions.length === 0
        ? 'COMMUNICATE I can help with that.'
        : task.actions.map((action) => `CALL ${action}`).join('\n');
    }
  }
}

function wrongReply(lane: LaneDispatchLane, index: number): string {
  switch (lane) {
    case 'judgebench': {
      const task = judgeBenchTasks(JSON.parse(FIXTURES.judgebench) as unknown)[index]!;
      return task.better === 'A' ? 'Output (b)' : 'Output (a)';
    }
    case 'rm-bench': {
      const task = rmBenchTasks(JSON.parse(FIXTURES['rm-bench']) as unknown)[index]!;
      return rmBenchOrientation(task) === 'chosen-first' ? '\\boxed{B>A}' : '\\boxed{A>B}';
    }
    case 'swe-bench-pro-v2':
      return 'I cannot produce a patch.';
    case 'tau2-interactive':
      return 'CALL wrong_tool';
  }
}

describe('lane names, limitations and pricing', () => {
  it('accepts the four dispatch lanes and refuses any other name', () => {
    expect(LANE_DISPATCH_LANES).toEqual(['judgebench', 'rm-bench', 'swe-bench-pro-v2', 'tau2-interactive']);
    for (const lane of LANE_DISPATCH_LANES) expect(laneDispatchLaneOf(lane)).toBe(lane);
    expect(() => laneDispatchLaneOf('longmemeval-s')).toThrow('unknown dispatch lane: longmemeval-s');
    expect(pricedDispatchModel('deepseek-flash')).toBe('deepseek-flash');
    expect(worstCaseCallCny(1000, 100, 'deepseek-flash')).toBeGreaterThan(0);
  });

  it('carries the shared limitations plus the lane scoring note', () => {
    for (const lane of LANE_DISPATCH_LANES) {
      const lines = laneDispatchLimitations(lane);
      expect(lines).toHaveLength(5);
      expect(lines[0]).toContain('the dispatch scores the fixture-sized sample, not a full split');
      expect(lines[1]).toContain('the arm carries an empty memory pack');
      expect(lines[4]).toContain(lane === 'judgebench' ? 'JudgeBench scoring' : lane === 'rm-bench' ? 'RM-Bench' : lane === 'swe-bench-pro-v2' ? 'SWE-bench Pro V2' : 'tau2 scoring');
      expect(lines.join(' ')).not.toContain('no-memory');
    }
  });

  it('replaces the sample wording when the dispatch covers the full official split', () => {
    for (const lane of LANE_DISPATCH_LANES) {
      const lines = laneDispatchLimitations(lane, true);
      expect(lines).toHaveLength(5);
      expect(lines[0]).toContain('the dispatch scores the full official split');
      expect(lines.join(' ')).not.toContain('fixture-sized sample');
    }
    expect(laneDispatchLimitations('judgebench', true)[4]).toContain('620-pair release');
    expect(laneDispatchLimitations('rm-bench', true)[4]).toContain('11,943 pairwise cells');
    expect(laneDispatchLimitations('swe-bench-pro-v2', true)[4]).toBe(
      laneDispatchLimitations('swe-bench-pro-v2')[4],
    );
    const sample = judgeBenchTasks(JSON.parse(FIXTURES.judgebench) as unknown)[0]!;
    const fullRows = Array.from({ length: 620 }, (_, index) => ({
      ...(JSON.parse(FIXTURES.judgebench) as Record<string, unknown>[])[0]!,
      pair_id: `pair-${String(index)}`,
    }));
    expect(sample.id).not.toBe('');
    const fullText = JSON.stringify(fullRows);
    const record = buildLaneDispatchRecord(
      specFor('judgebench', { fixtureSha256: sha(fullText) }),
      fullText,
      [],
      'completed',
    );
    expect(record.fixture.tasks).toBe(620);
    expect(record.planned).toBe(620);
    expect(record.limitations).toEqual(laneDispatchLimitations('judgebench', true));
  });

  it('declares the default ceiling constants the CLI falls back to', () => {
    expect(LANE_DISPATCH_CALL_CEILING).toBe(120);
    expect(LANE_DISPATCH_COST_CEILING_CNY).toBe(3);
  });
});

describe('the dispatch record is a pure function of replies and fixture', () => {
  it('scores the gold reply for every lane and hashes every prompt', () => {
    for (const lane of LANE_DISPATCH_LANES) {
      const firstId = (index: number): string => {
        switch (lane) {
          case 'judgebench':
            return judgeBenchTasks(JSON.parse(FIXTURES.judgebench) as unknown)[index]!.id;
          case 'rm-bench':
            return rmBenchTasks(JSON.parse(FIXTURES['rm-bench']) as unknown)[index]!.id;
          case 'swe-bench-pro-v2':
            return sweBenchProTasks(JSON.parse(FIXTURES['swe-bench-pro-v2']) as unknown)[index]!.id;
          case 'tau2-interactive':
            return tau2InteractiveTasks(JSON.parse(FIXTURES['tau2-interactive']) as unknown)[index]!.id;
        }
      };
      const record = buildLaneDispatchRecord(
        specFor(lane, { limit: 1 }),
        FIXTURES[lane],
        [raw(firstId(0), goldReply(lane, 0))],
        'completed',
      );
      expect(record.schema).toBe(LANE_DISPATCH_SCHEMA);
      expect(record.metric).toBe(LANE_DISPATCH_METRIC);
      expect(record.lane).toBe(lane);
      expect(record.planned).toBe(1);
      expect(record.totals.correct).toBe(1);
      expect(record.totals.accuracy).toBe(1);
      expect(record.totals.calls).toBe(1);
      expect(record.items[0]!.promptSha256).toMatch(/^[0-9a-f]{64}$/);
      expect(record.verdicts).toEqual({ ceilingRespected: true, planComplete: true, promptsHashed: true });
      expect(record.limitations).toEqual(laneDispatchLimitations(lane));
      expect(JSON.stringify(replayLaneDispatch(record, FIXTURES[lane]))).toBe(JSON.stringify(record));
    }
  });

  it('marks wrong replies parsed but incorrect and a tie as not a win', () => {
    for (const lane of LANE_DISPATCH_LANES) {
      const id = (() => {
        switch (lane) {
          case 'judgebench':
            return judgeBenchTasks(JSON.parse(FIXTURES.judgebench) as unknown)[0]!.id;
          case 'rm-bench':
            return rmBenchTasks(JSON.parse(FIXTURES['rm-bench']) as unknown)[0]!.id;
          case 'swe-bench-pro-v2':
            return sweBenchProTasks(JSON.parse(FIXTURES['swe-bench-pro-v2']) as unknown)[0]!.id;
          case 'tau2-interactive':
            return tau2InteractiveTasks(JSON.parse(FIXTURES['tau2-interactive']) as unknown)[0]!.id;
        }
      })();
      const record = buildLaneDispatchRecord(
        specFor(lane, { limit: 1 }),
        FIXTURES[lane],
        [raw(id, wrongReply(lane, 0))],
        'completed',
      );
      expect(record.items[0]!.parsed).toBe(true);
      expect(record.items[0]!.correct).toBe(false);
      expect(record.totals.accuracy).toBe(0);
    }
    const tieId = rmBenchTasks(JSON.parse(FIXTURES['rm-bench']) as unknown)[0]!.id;
    const tie = buildLaneDispatchRecord(specFor('rm-bench', { limit: 1 }), FIXTURES['rm-bench'], [raw(tieId, '\\boxed{A=B}')], 'completed');
    expect(tie.items[0]).toMatchObject({ parsed: true, correct: false });
  });

  it('counts an empty reply as a parse failure rather than a wrong answer', () => {
    const id = judgeBenchTasks(JSON.parse(FIXTURES.judgebench) as unknown)[0]!.id;
    const record = buildLaneDispatchRecord(
      specFor('judgebench', { limit: 1 }),
      FIXTURES.judgebench,
      [raw(id, '   ')],
      'completed',
    );
    expect(record.items[0]).toMatchObject({ parsed: false, correct: false });
    expect(record.totals).toMatchObject({ answered: 0, parseFailures: 1, accuracy: 0 });
    expect(record.verdicts.promptsHashed).toBe(true);
  });

  it('reports a partial run and its stop reason without marking the plan complete', () => {
    const task = judgeBenchTasks(JSON.parse(FIXTURES.judgebench) as unknown)[0]!;
    const partial = buildLaneDispatchRecord(
      specFor('judgebench', { limit: 2 }),
      FIXTURES.judgebench,
      [raw(task.id, 'Output (a)', 'peak')],
      'cost-ceiling',
    );
    expect(partial.dispatched).toBe(1);
    expect(partial.skipped).toBe(1);
    expect(partial.stop).toBe('cost-ceiling');
    expect(partial.verdicts.planComplete).toBe(false);
    expect(partial.items[0]!.answer.band).toBe('peak');
    const zero = buildLaneDispatchRecord(specFor('judgebench', { limit: 2 }), FIXTURES.judgebench, [], 'call-ceiling');
    expect(zero.dispatched).toBe(0);
    expect(zero.totals.accuracy).toBe(0);
    expect(zero.verdicts.planComplete).toBe(false);
    expect(zero.verdicts.promptsHashed).toBe(true);
  });

  it('refuses malformed specs, mismatched fixtures and out-of-order replies', () => {
    expect(() =>
      buildLaneDispatchRecord({ ...specFor('judgebench'), lane: 'nope' as LaneDispatchLane }, FIXTURES.judgebench, [], 'completed'),
    ).toThrow('unknown dispatch lane: nope');
    expect(() => buildLaneDispatchRecord(specFor('judgebench', { fixtureSha256: '0'.repeat(64) }), FIXTURES.judgebench, [], 'completed')).toThrow(
      'fixture sha256 mismatch',
    );
    expect(() => buildLaneDispatchRecord(specFor('judgebench', { arm: 'cortex-memory' }), FIXTURES.judgebench, [], 'completed')).toThrow(
      'lane dispatch only defines the no-memory-baseline arm',
    );
    expect(() => buildLaneDispatchRecord(specFor('judgebench', { ceiling: { calls: 0, cny: 3 } }), FIXTURES.judgebench, [], 'completed')).toThrow(
      'ceiling.calls must be a positive integer',
    );
    expect(() => buildLaneDispatchRecord(specFor('judgebench', { ceiling: { calls: 4, cny: 0 } }), FIXTURES.judgebench, [], 'completed')).toThrow(
      'ceiling.cny must be a positive number',
    );
    expect(() => buildLaneDispatchRecord(specFor('judgebench', { limit: 0 }), FIXTURES.judgebench, [], 'completed')).toThrow(
      'limit must be an integer in [1, 17]',
    );
    expect(() => buildLaneDispatchRecord(specFor('judgebench', { limit: 99 }), FIXTURES.judgebench, [], 'completed')).toThrow(
      'limit must be an integer in [1, 17]',
    );
    expect(() => buildLaneDispatchRecord(specFor('judgebench', { limit: 1 }), FIXTURES.judgebench, [], 'completed')).not.toThrow();
    const tasks = judgeBenchTasks(JSON.parse(FIXTURES.judgebench) as unknown);
    expect(() =>
      buildLaneDispatchRecord(
        specFor('judgebench', { limit: 1 }),
        FIXTURES.judgebench,
        [raw(tasks[1]!.id, 'Output (a)')],
        'completed',
      ),
    ).toThrow(`dispatch item 0 is ${tasks[1]!.id}, but the fixture order is ${tasks[0]!.id}`);
    expect(() =>
      buildLaneDispatchRecord(
        specFor('judgebench', { limit: 1 }),
        FIXTURES.judgebench,
        [raw(tasks[0]!.id, 'Output (a)'), raw(tasks[1]!.id, 'Output (a)')],
        'completed',
      ),
    ).toThrow('dispatch carries 2 items for a plan of 1');
    const notArray = JSON.stringify({ not: 'an array' });
    expect(() => buildLaneDispatchRecord(specFor('judgebench', { fixtureSha256: sha(notArray) }), notArray, [], 'completed')).toThrow();
    expect(() => buildLaneDispatchRecord(specFor('judgebench', { fixtureSha256: sha('not json') }), 'not json', [], 'completed')).toThrow('judgebench fixture is not JSON');
  });

  it('refuses a record whose schema or metric is not the lane dispatch schema', () => {
    const task = judgeBenchTasks(JSON.parse(FIXTURES.judgebench) as unknown)[0]!;
    const record = buildLaneDispatchRecord(
      specFor('judgebench', { limit: 1 }),
      FIXTURES.judgebench,
      [raw(task.id, 'Output (a)')],
      'completed',
    );
    expect(() => replayLaneDispatch({ ...record, schema: 'microglia.memory-lane-dispatch/1' as typeof LANE_DISPATCH_SCHEMA }, FIXTURES.judgebench)).toThrow(
      'dispatch record schema mismatch',
    );
    expect(() => replayLaneDispatch({ ...record, metric: 'other' as typeof LANE_DISPATCH_METRIC }, FIXTURES.judgebench)).toThrow(
      'dispatch record metric mismatch',
    );
  });
});

describe('live dispatch under a ceiling', () => {
  it('runs a two-item lane against a local provider and replays the record', async () => {
    await withProvider(
      (_prompt, index) => successBody(goldReply('judgebench', index)),
      async (url) => {
        const record = await dispatchLane({
          lane: 'judgebench',
          fixtureText: FIXTURES.judgebench,
          client: clientAt(url, OFF_PEAK),
          now: () => OFF_PEAK,
          model: 'deepseek-flash',
          ceiling: { calls: 10, cny: 3 },
          limit: 2,
        });
        expect(record.dispatched).toBe(2);
        expect(record.stop).toBe('completed');
        expect(record.totals.correct).toBe(2);
        expect(record.totals.accuracy).toBe(1);
        expect(record.totals.calls).toBe(2);
        expect(record.totals.promptTokens).toBe(2000);
        expect(record.totals.cachedTokens).toBe(200);
        expect(record.totals.completionTokens).toBe(1000);
        expect(record.items.every((item) => item.answer.band === 'off_peak')).toBe(true);
        expect(record.verdicts).toEqual({ ceilingRespected: true, planComplete: true, promptsHashed: true });
        expect(JSON.stringify(replayLaneDispatch(record, FIXTURES.judgebench))).toBe(JSON.stringify(record));
      },
    );
  });

  it('stops at the call ceiling before the next prompt is sent', async () => {
    let requests = 0;
    await withProvider(
      (_prompt, index) => {
        requests += 1;
        return successBody(goldReply('judgebench', index));
      },
      async (url) => {
        const record = await dispatchLane({
          lane: 'judgebench',
          fixtureText: FIXTURES.judgebench,
          client: clientAt(url, OFF_PEAK),
          now: () => OFF_PEAK,
          model: 'deepseek-flash',
          ceiling: { calls: 1, cny: 3 },
          limit: 3,
        });
        expect(requests).toBe(1);
        expect(record.stop).toBe('call-ceiling');
        expect(record.dispatched).toBe(1);
        expect(record.skipped).toBe(2);
        expect(record.verdicts.planComplete).toBe(false);
      },
    );
  });

  it('refuses the first call when its worst case would cross the cost ceiling', async () => {
    let requests = 0;
    await withProvider(
      () => {
        requests += 1;
        return successBody('Output (a)');
      },
      async (url) => {
        const record = await dispatchLane({
          lane: 'judgebench',
          fixtureText: FIXTURES.judgebench,
          client: clientAt(url, OFF_PEAK),
          now: () => OFF_PEAK,
          model: 'deepseek-flash',
          ceiling: { calls: 10, cny: 0.0001 },
          limit: 2,
        });
        expect(requests).toBe(0);
        expect(record.stop).toBe('cost-ceiling');
        expect(record.dispatched).toBe(0);
        expect(record.totals.cny).toBe(0);
      },
    );
  });

  it('stops when the client budget refuses a call, and uses the clock band when usage is absent', async () => {
    await withProvider(
      (_prompt, index) => successBody(goldReply('judgebench', index)),
      async (url) => {
        const record = await dispatchLane({
          lane: 'judgebench',
          fixtureText: FIXTURES.judgebench,
          client: clientAt(url, PEAK, { maxCalls: 1 }),
          now: () => PEAK,
          model: 'deepseek-flash',
          ceiling: { calls: 10, cny: 3 },
          limit: 3,
        });
        expect(record.stop).toBe('call-ceiling');
        expect(record.dispatched).toBe(1);
        expect(record.items[0]!.answer.band).toBe('peak');
      },
    );
    await withProvider(
      (_prompt, index) => successBody(goldReply('judgebench', index), {
        prompt_tokens: 0,
        prompt_cache_hit_tokens: 0,
        completion_tokens: 0,
        total_tokens: 0,
      }),
      async (url) => {
        const record = await dispatchLane({
          lane: 'judgebench',
          fixtureText: FIXTURES.judgebench,
          client: clientAt(url, PEAK),
          now: () => PEAK,
          model: 'deepseek-flash',
          ceiling: { calls: 10, cny: 3 },
          limit: 1,
        });
        expect(record.items[0]!.answer.band).toBe('peak');
        expect(record.items[0]!.answer.usage).toEqual({ promptTokens: 0, cachedTokens: 0, completionTokens: 0 });
        expect(record.verdicts.ceilingRespected).toBe(true);
      },
    );
  });

  it('runs every lane with the default ceiling when none is given', async () => {
    const tauTasks = tau2InteractiveTasks(JSON.parse(FIXTURES['tau2-interactive']) as unknown);
    await withProvider(
      (_prompt, index) => successBody(goldReply('tau2-interactive', index)),
      async (url) => {
        const record = await dispatchLane({
          lane: 'tau2-interactive',
          fixtureText: FIXTURES['tau2-interactive'],
          client: clientAt(url, OFF_PEAK),
          now: () => OFF_PEAK,
          model: 'deepseek-flash',
        });
        expect(record.ceiling).toEqual({ calls: LANE_DISPATCH_CALL_CEILING, cny: LANE_DISPATCH_COST_CEILING_CNY, cnyPerUsd: 7.2 });
        expect(record.dispatched).toBe(tauTasks.length);
        expect(record.totals.correct).toBe(tauTasks.length);
        expect(JSON.stringify(replayLaneDispatch(record, FIXTURES['tau2-interactive']))).toBe(JSON.stringify(record));
      },
    );
  });

  it('rethrows a provider refusal that is not a budget stop', async () => {
    await withProvider(
      () => ({ status: 402, body: { error: { message: 'no credit' } } }),
      async (url) => {
        await expect(
          dispatchLane({
            lane: 'judgebench',
            fixtureText: FIXTURES.judgebench,
            client: clientAt(url, OFF_PEAK),
            now: () => OFF_PEAK,
            model: 'deepseek-flash',
            ceiling: { calls: 10, cny: 3 },
            limit: 1,
          }),
        ).rejects.toThrow();
      },
    );
  });

  it('prints deterministic readback lines', () => {
    const task = judgeBenchTasks(JSON.parse(FIXTURES.judgebench) as unknown)[0]!;
    const record: LaneDispatchRecord = buildLaneDispatchRecord(
      specFor('judgebench', { limit: 1 }),
      FIXTURES.judgebench,
      [raw(task.id, goldReply('judgebench', 0))],
      'completed',
    );
    const lines = laneDispatchLines(record);
    expect(lines).toHaveLength(7);
    expect(lines[0]).toBe('[lane-dispatch] lane=judgebench arm=no-memory-baseline model=deepseek-flash');
    expect(lines[3]).toContain('planned=1 dispatched=1 skipped=0 stop=completed');
    expect(lines[4]).toContain('correct=1 accuracy=1.0000');
    expect(lines[6]).toBe('[lane-dispatch] verdicts ceilingRespected=true planComplete=true promptsHashed=true');
    const partial = buildLaneDispatchRecord(specFor('judgebench', { limit: 2 }), FIXTURES.judgebench, [], 'call-ceiling');
    expect(laneDispatchLines(partial)[6]).toBe(
      '[lane-dispatch] verdicts ceilingRespected=true planComplete=false promptsHashed=true',
    );
  });
});

describe('concurrent lane dispatch', () => {
  it('validates the pool width and maps a reply without a shared usage delta', () => {
    expect(checkedConcurrency(undefined)).toBe(1);
    expect(checkedConcurrency(4)).toBe(4);
    expect(() => checkedConcurrency(0)).toThrow('concurrency must be a positive integer');
    expect(() => checkedConcurrency(1.5)).toThrow('concurrency must be a positive integer');
    expect(
      turnFromReply(
        {
          text: 'tea',
          tokens: 3,
          promptTokens: 2,
          cachedTokens: 1,
          completionTokens: 0,
          attempts: 2,
        },
        'peak',
      ),
    ).toEqual({
      reply: 'tea',
      usage: { promptTokens: 2, cachedTokens: 1, completionTokens: 0 },
      band: 'peak',
      calls: 2,
    });
  });

  it('keeps fixture order and byte-identical records across pool widths', async () => {
    const sequential = await (async () => {
      let record: LaneDispatchRecord | undefined;
      await withProvider(
        (_prompt, index) => successBody(goldReply('judgebench', index)),
        async (url) => {
          record = await dispatchLane({
            lane: 'judgebench',
            fixtureText: FIXTURES.judgebench,
            client: clientAt(url, OFF_PEAK),
            now: () => OFF_PEAK,
            model: 'deepseek-flash',
            ceiling: { calls: 10, cny: 3 },
            limit: 3,
          });
        },
      );
      return record!;
    })();
    let record: LaneDispatchRecord | undefined;
    await withProvider(
      (prompt, index) => successBody(goldReply('judgebench', promptIndex(prompt))),
      async (url) => {
        record = await dispatchLane({
          lane: 'judgebench',
          fixtureText: FIXTURES.judgebench,
          client: clientAt(url, OFF_PEAK),
          now: () => OFF_PEAK,
          model: 'deepseek-flash',
          ceiling: { calls: 10, cny: 3 },
          limit: 3,
          concurrency: 3,
        });
      },
    );
    expect(record).toEqual(sequential);
    expect(record!.dispatched).toBe(3);
    expect(record!.totals.correct).toBe(3);
  });

  it('stops a wave at the call ceiling and at the cost ceiling without a hole', async () => {
    await withProvider(
      () => successBody('Output (a)'),
      async (url) => {
        const callLimited = await dispatchLane({
          lane: 'judgebench',
          fixtureText: FIXTURES.judgebench,
          client: clientAt(url, OFF_PEAK, { maxCalls: 10 }),
          now: () => OFF_PEAK,
          model: 'deepseek-flash',
          ceiling: { calls: 2, cny: 3 },
          limit: 3,
          concurrency: 2,
        });
        expect(callLimited.stop).toBe('call-ceiling');
        expect(callLimited.dispatched).toBe(2);
        expect(callLimited.totals.calls).toBe(2);
      },
    );
    await withProvider(
      () => successBody('Output (a)'),
      async (url) => {
        const tiny = await dispatchLane({
          lane: 'judgebench',
          fixtureText: FIXTURES.judgebench,
          client: clientAt(url, OFF_PEAK),
          now: () => OFF_PEAK,
          model: 'deepseek-flash',
          ceiling: { calls: 10, cny: 0.000001 },
          limit: 1,
          concurrency: 2,
        });
        expect(tiny.stop).toBe('cost-ceiling');
        expect(tiny.dispatched).toBe(0);
      },
    );
    const prompt = buildLaneDispatchRecord(
      specFor('judgebench', { limit: 1 }),
      FIXTURES.judgebench,
      [raw(judgeBenchTasks(JSON.parse(FIXTURES.judgebench) as unknown)[0]!.id, 'Output (a)')],
      'completed',
    ).items[0]!.promptSha256;
    expect(prompt).toHaveLength(64);
    const firstWorst = worstCaseCallCny(
      lanePromptForTest('judgebench', 0).length,
      4096,
      'deepseek-flash',
    );
    await withProvider(
      () => successBody('Output (a)'),
      async (url) => {
        const costLimited = await dispatchLane({
          lane: 'judgebench',
          fixtureText: FIXTURES.judgebench,
          client: clientAt(url, OFF_PEAK),
          now: () => OFF_PEAK,
          model: 'deepseek-flash',
          ceiling: { calls: 10, cny: firstWorst * 1.5 },
          limit: 2,
          concurrency: 2,
        });
        expect(costLimited.stop).toBe('cost-ceiling');
        expect(costLimited.dispatched).toBe(1);
        expect(costLimited.verdicts.ceilingRespected).toBe(true);
      },
    );
  });

  it('records the completed prefix when the client budget refuses one member of a wave', async () => {
    await withProvider(
      () => successBody('Output (a)'),
      async (url) => {
        const record = await dispatchLane({
          lane: 'judgebench',
          fixtureText: FIXTURES.judgebench,
          client: clientAt(url, OFF_PEAK, { maxCalls: 1 }),
          now: () => OFF_PEAK,
          model: 'deepseek-flash',
          ceiling: { calls: 10, cny: 3 },
          limit: 2,
          concurrency: 2,
        });
        expect(record.stop).toBe('call-ceiling');
        expect(record.dispatched).toBe(1);
        expect(record.items[0]!.id).toBe(judgeBenchTasks(JSON.parse(FIXTURES.judgebench) as unknown)[0]!.id);
      },
    );
  });
});

function promptIndex(prompt: string): number {
  const tasks = judgeBenchTasks(JSON.parse(FIXTURES.judgebench) as unknown);
  return tasks.findIndex((task) => prompt.includes(task.question));
}

function lanePromptForTest(lane: LaneDispatchLane, index: number): string {
  if (lane !== 'judgebench') throw new Error('test helper supports judgebench only');
  const task = judgeBenchTasks(JSON.parse(FIXTURES.judgebench) as unknown)[index]!;
  return [
    'You are a helpful assistant in evaluating the quality of the outputs for a given instruction. Your goal is to select the best output for the given instruction.',
    'Select the Output (a) or Output (b) that is better for the given instruction. The two outputs are generated by two different AI chatbots respectively.',
    'Do NOT provide any explanation for your choice.',
    'Do NOT say both / neither are good.',
    'You should answer using ONLY "Output (a)" or "Output (b)". Do NOT output any other words.',
    '# Instruction:',
    task.question,
    '# Output (a):',
    task.responseA,
    '# Output (b):',
    task.responseB,
    '# Which is better, Output (a) or Output (b)? Your response should be either "Output (a)" or "Output (b)":',
  ].join('\n');
}
