import { createHash } from 'node:crypto';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { describe, expect, it } from 'vitest';
import {
  LME_DECOMPOSE_ARM,
  LME_DECOMPOSE_BASELINE_ARM,
  LME_DECOMPOSE_FIXTURE_SCHEMA,
  LME_DECOMPOSE_METRIC,
  LME_DECOMPOSE_SCHEMA,
  buildDecomposeAnswerPrompt,
  buildDecomposePlanPrompt,
  buildDecomposeRecord,
  checkDecomposeTargets,
  decomposeLines,
  deriveDecomposeTargets,
  replayDecomposePilot,
  runDecomposePilot,
  type DecomposeRecord,
  type DecomposeTargets,
} from '../longmemeval-decompose-pilot.js';
import type { DispatchTurnInput } from '../memory-lane-dispatch.js';
import type { LongMemEvalTask } from '../memory-lane-adapters.js';
import { LlmClient } from '../model-client.js';

function sha(text: string): string {
  return createHash('sha256').update(text, 'utf8').digest('hex');
}

const IDS = Array.from({ length: 500 }, (_, index) => `t-${String(index).padStart(3, '0')}`);

function lmeRow(id: string): Record<string, unknown> {
  return {
    question_id: id,
    question_type: 'multi-session',
    question: 'How many model kits have I worked on?',
    answer: '3',
    question_date: '2023/06/01 (Thu) 10:00',
    haystack_dates: ['2023/05/10 (Wed) 10:00'],
    haystack_session_ids: ['s-0'],
    haystack_sessions: [[{ role: 'user', content: 'I have worked on 3 model kits.' }]],
    answer_session_ids: ['s-0'],
  };
}

const FIXTURE_TEXT = JSON.stringify(IDS.map((id) => lmeRow(id)));

function r500Of(correctOf: (index: number) => boolean = (index) => index >= 60): Record<string, unknown> {
  return {
    arm: LME_DECOMPOSE_BASELINE_ARM,
    items: IDS.map((id, index) => ({ id, correct: correctOf(index) })),
  };
}

function targetsOf(): DecomposeTargets {
  return deriveDecomposeTargets(r500Of(), 'a'.repeat(64));
}

const TARGETS = targetsOf();
const SPEC = {
  model: 'deepseek-flash',
  ceiling: { calls: 1600, cny: 6 },
  targetsSha256: 'b'.repeat(64),
  fixtureSha256: sha(FIXTURE_TEXT),
};

function turn(reply: string, overrides: Partial<DispatchTurnInput> = {}): DispatchTurnInput {
  return {
    reply,
    usage: { promptTokens: 1000, cachedTokens: 100, completionTokens: 200 },
    band: 'off_peak',
    calls: 1,
    ...overrides,
  };
}

function rawItem(id: string, overrides: Partial<{ plan: DispatchTurnInput; answer: DispatchTurnInput; judge: DispatchTurnInput | undefined }> = {}) {
  return {
    id,
    plan: overrides.plan ?? turn('- 2023/05/10: 3 model kits'),
    answer: overrides.answer ?? turn('3'),
    ...('judge' in overrides ? (overrides.judge === undefined ? {} : { judge: overrides.judge }) : { judge: turn('Yes') }),
  };
}

function rawAll(overrides: { answer?: string; judge?: string; plan?: string } = {}) {
  return IDS.map((id) =>
    rawItem(id, {
      ...(overrides.plan === undefined ? {} : { plan: turn(overrides.plan) }),
      ...(overrides.answer === undefined ? {} : { answer: turn(overrides.answer) }),
      ...(overrides.judge === undefined ? {} : { judge: turn(overrides.judge) }),
    }),
  );
}

describe('decompose prompts', () => {
  it('builds a deterministic plan prompt that carries the notes and forbids the answer', () => {
    const task = {
      id: 't-000',
      question: 'How many model kits have I worked on?',
      questionDate: '2023/06/01 (Thu) 10:00',
    } as LongMemEvalTask;
    const prompt = buildDecomposePlanPrompt(task, '- [2023/05/10] user: 3 model kits');
    expect(prompt).toBe(buildDecomposePlanPrompt(task, '- [2023/05/10] user: 3 model kits'));
    expect(prompt).toContain('Memory notes:');
    expect(prompt).toContain('- [2023/05/10] user: 3 model kits');
    expect(prompt).toContain('Question (asked at 2023/06/01 (Thu) 10:00): How many model kits have I worked on?');
    expect(prompt).toContain('Do not answer the question.');
    expect(prompt.endsWith('\nPlan:')).toBe(true);
  });

  it('builds an answer prompt from the plan alone without re-reading the pack', () => {
    const task = { id: 't-000', question: 'How many?', questionDate: '2023/06/01' } as LongMemEvalTask;
    const prompt = buildDecomposeAnswerPrompt(task, '- plan line');
    expect(prompt).toBe(buildDecomposeAnswerPrompt(task, '- plan line'));
    expect(prompt).toContain('Evidence plan:\n- plan line');
    expect(prompt).not.toContain('Memory notes:');
    expect(prompt).toContain('Question (asked at 2023/06/01): How many?');
    expect(prompt.endsWith('\nAnswer:')).toBe(true);
  });
});

describe('deriveDecomposeTargets and checkDecomposeTargets', () => {
  it('derives 500 rows with 440 correct from the R500 shape', () => {
    const derived = targetsOf();
    expect(derived.schema).toBe(LME_DECOMPOSE_FIXTURE_SCHEMA);
    expect(derived.source).toEqual({
      record: 'poc-memory-lane-full-lme-window-budget48k-r500',
      recordSha256: 'a'.repeat(64),
      arm: LME_DECOMPOSE_BASELINE_ARM,
    });
    expect(derived.rows).toHaveLength(500);
    expect(derived.rows.filter((row) => row.baselineCorrect)).toHaveLength(440);
    expect(derived.rows[0]).toEqual({ id: 't-000', baselineCorrect: false });
  });

  it('rejects malformed R500 records', () => {
    expect(() => deriveDecomposeTargets(null, 'x')).toThrow('R500 record must carry an items array');
    expect(() => deriveDecomposeTargets({ arm: LME_DECOMPOSE_BASELINE_ARM }, 'x')).toThrow(
      'R500 record must carry an items array',
    );
    expect(() => deriveDecomposeTargets({ ...r500Of(), arm: 'other' }, 'x')).toThrow(
      `R500 record must be the ${LME_DECOMPOSE_BASELINE_ARM} arm`,
    );
    expect(() =>
      deriveDecomposeTargets({ arm: LME_DECOMPOSE_BASELINE_ARM, items: [{ id: 'x' }] }, 'x'),
    ).toThrow('R500 record item must carry an id and a correct boolean');
    expect(() =>
      deriveDecomposeTargets(
        { arm: LME_DECOMPOSE_BASELINE_ARM, items: IDS.slice(0, 499).map((id) => ({ id, correct: id >= 't-060' })) },
        'x',
      ),
    ).toThrow('R500 record must carry 500 items, got 499');
    expect(() => deriveDecomposeTargets(r500Of(() => true), 'x')).toThrow(
      'R500 record must mark 440 correct tasks, got 500',
    );
  });

  it('accepts a well-formed targets fixture', () => {
    const checked = checkDecomposeTargets(JSON.parse(JSON.stringify(TARGETS)) as unknown);
    expect(checked.rows).toHaveLength(500);
    expect(checked.rows[0]).toEqual({ id: 't-000', baselineCorrect: false });
  });

  it('rejects a malformed targets fixture with a named reason', () => {
    const base = JSON.parse(JSON.stringify(TARGETS)) as Record<string, unknown>;
    const cases: readonly [string, (value: Record<string, unknown>) => void, string][] = [
      ['type', () => undefined, 'decompose targets must be an object'],
      ['schema', (value) => (value['schema'] = 'x'), `decompose targets schema must be ${LME_DECOMPOSE_FIXTURE_SCHEMA}`],
      ['source', (value) => (value['source'] = null), 'decompose targets source must name record, recordSha256 and arm'],
      [
        'source field',
        (value) => ((value['source'] as Record<string, unknown>)['arm'] = ''),
        'decompose targets source must name record, recordSha256 and arm',
      ],
      ['rows type', (value) => (value['rows'] = null), 'decompose targets rows must be an array'],
      [
        'rows count',
        (value) => ((value['rows'] as unknown[]).pop()),
        'decompose targets must number 500 rows',
      ],
      [
        'row shape',
        (value) => ((value['rows'] as unknown[])[0] = { id: '' }),
        'decompose targets row must carry an id and a baselineCorrect flag',
      ],
      [
        'row repeat',
        (value) => {
          const rows = value['rows'] as Record<string, unknown>[];
          rows[1] = { ...rows[0]! };
        },
        'decompose targets row t-000 repeats',
      ],
      [
        'wrong count',
        (value) => {
          const rows = value['rows'] as Record<string, unknown>[];
          rows[0]!['baselineCorrect'] = true;
        },
        'decompose targets must mark 60 wrong tasks, got 59',
      ],
    ];
    for (const [label, mutate, message] of cases) {
      if (label === 'type') {
        expect(() => checkDecomposeTargets(null), label).toThrow(message);
        continue;
      }
      const copy = JSON.parse(JSON.stringify(base)) as Record<string, unknown>;
      mutate(copy);
      expect(() => checkDecomposeTargets(copy), label).toThrow(message);
    }
  });
});

describe('buildDecomposeRecord', () => {
  it('builds a 500-task record whose every aggregate is arithmetic over the replies', async () => {
    const record = await buildDecomposeRecord(SPEC, TARGETS, FIXTURE_TEXT, rawAll(), 'completed');
    expect(record.schema).toBe(LME_DECOMPOSE_SCHEMA);
    expect(record.metric).toBe(LME_DECOMPOSE_METRIC);
    expect(record.arm).toBe(LME_DECOMPOSE_ARM);
    expect(record.baseline).toEqual({
      arm: LME_DECOMPOSE_BASELINE_ARM,
      correct: 440,
      total: 500,
    });
    expect(record.model).toBe('deepseek-flash');
    expect(record.ceiling).toEqual({ calls: 1600, cny: 6, cnyPerUsd: 7.2 });
    expect(record.generation).toEqual({
      planMaxTokens: 384,
      planThinking: 'off',
      answerMaxTokens: 512,
      judgeMaxTokens: 512,
      judgeThinking: 'off',
    });
    expect(record.targets).toEqual({
      sha256: 'b'.repeat(64),
      total: 500,
      wrong: 60,
      recordSha256: 'a'.repeat(64),
    });
    expect(record.fixture).toEqual({ sha256: sha(FIXTURE_TEXT), tasks: 500 });
    expect(record.planned).toBe(500);
    expect(record.dispatched).toBe(500);
    expect(record.stop).toBe('completed');
    expect(record.totals).toMatchObject({
      tasks: 500,
      plans: 500,
      planEmpty: 0,
      answers: 500,
      judgeCalls: 500,
      calls: 1500,
      promptTokens: 1_500_000,
      cachedTokens: 150_000,
      completionTokens: 300_000,
      parsed: 500,
      parseFailures: 0,
      judgeComplete: 500,
      correct: 500,
      baselineCorrect: 440,
      recovered: 60,
      lost: 0,
      net: 60,
      accuracy: 1,
      baselineAccuracy: 0.88,
      deltaPp: 12,
    });
    expect(record.totals.cny).toBe(2.7576);
    expect(record.verdicts).toEqual({
      ceilingRespected: true,
      planComplete: true,
      judgeComplete: true,
      promptsHashed: true,
      targetsMatched: true,
      parseGuard: true,
    });
    expect(record.verdict).toEqual({
      outcome: 'proceed',
      correct: 500,
      baselineCorrect: 440,
      recovered: 60,
      lost: 0,
      net: 60,
      gate: 8,
      deltaPp: 12,
    });
    expect(record.limitations).toHaveLength(7);
    expect(record.items[0]!.baselineCorrect).toBe(false);
    expect(record.items[0]!.recovered).toBe(true);
    expect(record.items[0]!.lost).toBe(false);
    expect(record.items[0]!.pack.rendered).toContain('I have worked on 3 model kits.');
  });

  it('bills a peak-band turn at the peak row', async () => {
    const items = rawAll();
    items[0] = rawItem(IDS[0]!, { plan: turn('- plan', { band: 'peak' }) });
    const record = await buildDecomposeRecord(SPEC, TARGETS, FIXTURE_TEXT, items, 'completed');
    expect(record.items[0]!.plan.band).toBe('peak');
    expect(record.totals.cny).toBeGreaterThan(2.7576);
  });

  it('retires when no target recovers and baseline-correct tasks are lost', async () => {
    const record = await buildDecomposeRecord(SPEC, TARGETS, FIXTURE_TEXT, rawAll({ judge: 'No' }), 'completed');
    expect(record.totals.correct).toBe(0);
    expect(record.totals.recovered).toBe(0);
    expect(record.totals.lost).toBe(440);
    expect(record.totals.net).toBe(-440);
    expect(record.verdict.outcome).toBe('retire');
    expect(record.totals.deltaPp).toBe(-88);
  });

  it('reads a partial recovery between the gate and the ceiling as proceed', async () => {
    const items = rawAll();
    for (let index = 0; index < 60; index += 1) {
      items[index] = rawItem(IDS[index]!, { judge: turn(index < 8 ? 'Yes' : 'No') });
    }
    const record = await buildDecomposeRecord(SPEC, TARGETS, FIXTURE_TEXT, items, 'completed');
    expect(record.totals.recovered).toBe(8);
    expect(record.totals.lost).toBe(0);
    expect(record.totals.net).toBe(8);
    expect(record.verdict.outcome).toBe('proceed');
    expect(record.totals.accuracy).toBe(448 / 500);
    expect(record.totals.deltaPp).toBe(1.6);
  });

  it('marks an empty plan and an unparseable answer and refuses a judge for it', async () => {
    const items = rawAll();
    // An unparseable answer carries no judge turn.
    items[0] = rawItem(IDS[0]!, { plan: turn('   '), answer: turn('   '), judge: undefined });
    const record = await buildDecomposeRecord(SPEC, TARGETS, FIXTURE_TEXT, items, 'completed');
    expect(record.totals.planEmpty).toBe(1);
    expect(record.totals.parseFailures).toBe(1);
    expect(record.items[0]!.parsed).toBe(false);
    expect(record.items[0]!.judgeVerdict).toBeNull();
    expect(record.items[0]!.correct).toBe(false);
    expect(record.items[0]!.judge).toBeUndefined();
    expect(record.verdicts.parseGuard).toBe(true);
    expect(record.verdicts.judgeComplete).toBe(true);
    expect(record.verdict.outcome).toBe('proceed');
  });

  it('refuses more than one parse failure as parse_guard', async () => {
    const items = rawAll();
    items[0] = rawItem(IDS[0]!, { answer: turn('') });
    delete (items[0] as Record<string, unknown>)['judge'];
    items[1] = rawItem(IDS[1]!, { answer: turn('') });
    delete (items[1] as Record<string, unknown>)['judge'];
    const record = await buildDecomposeRecord(SPEC, TARGETS, FIXTURE_TEXT, items, 'completed');
    expect(record.totals.parseFailures).toBe(2);
    expect(record.verdicts.parseGuard).toBe(false);
    expect(record.verdict.outcome).toBe('parse_guard');
  });

  it('calls a run incomplete when a judge is missing, a ceiling cut it or the plan is short', async () => {
    const missingJudge = rawAll();
    delete (missingJudge[1] as Record<string, unknown>)['judge'];
    const unjudged = await buildDecomposeRecord(SPEC, TARGETS, FIXTURE_TEXT, missingJudge, 'completed');
    expect(unjudged.verdicts.judgeComplete).toBe(false);
    expect(unjudged.verdict.outcome).toBe('incomplete');

    const short = await buildDecomposeRecord(
      SPEC,
      TARGETS,
      FIXTURE_TEXT,
      rawAll().slice(0, 2),
      'completed',
    );
    expect(short.verdicts.planComplete).toBe(false);
    expect(short.verdicts.targetsMatched).toBe(false);
    expect(short.verdict.outcome).toBe('incomplete');

    const cut = await buildDecomposeRecord(SPEC, TARGETS, FIXTURE_TEXT, rawAll(), 'call-ceiling');
    expect(cut.verdicts.planComplete).toBe(false);
    expect(cut.verdict.outcome).toBe('incomplete');

    const empty = await buildDecomposeRecord(SPEC, TARGETS, FIXTURE_TEXT, [], 'cost-ceiling');
    expect(empty.verdicts.promptsHashed).toBe(false);
    expect(empty.verdicts.judgeComplete).toBe(false);
    expect(empty.verdict.outcome).toBe('incomplete');
  });

  it('flags the ceiling when calls or CNY exceed the registered ceilings', async () => {
    const overCalls = await buildDecomposeRecord(
      { ...SPEC, ceiling: { calls: 100, cny: 6 } },
      TARGETS,
      FIXTURE_TEXT,
      rawAll(),
      'completed',
    );
    expect(overCalls.verdicts.ceilingRespected).toBe(false);
    const overCny = await buildDecomposeRecord(
      { ...SPEC, ceiling: { calls: 1600, cny: 1 } },
      TARGETS,
      FIXTURE_TEXT,
      rawAll(),
      'completed',
    );
    expect(overCny.verdicts.ceilingRespected).toBe(false);
  });

  it('rejects malformed raw items and mismatched targets', async () => {
    const good = rawAll();
    const cases: readonly [string, () => unknown[], string][] = [
      ['item type', () => [null, ...good.slice(1)], 'decompose pilot item must be an object'],
      [
        'id',
        () => [{ ...good[0]!, id: '' }, ...good.slice(1)],
        'decompose pilot item must carry an id',
      ],
      [
        'plan',
        () => [{ ...good[0]!, plan: { reply: 7 } }, ...good.slice(1)],
        `decompose pilot item ${IDS[0]!}: plan must be a turn`,
      ],
      [
        'answer',
        () => [{ ...good[0]!, answer: { reply: '3', band: 'noon', calls: 1, usage: {} } }, ...good.slice(1)],
        `decompose pilot item ${IDS[0]!}: answer must be a turn`,
      ],
      [
        'answer turn shape',
        () => [{ ...good[0]!, answer: { reply: '3', band: 'off_peak', calls: 0, usage: {} } }, ...good.slice(1)],
        `decompose pilot item ${IDS[0]!}: answer must be a turn`,
      ],
      [
        'answer usage',
        () => [
          {
            ...good[0]!,
            answer: { reply: '3', band: 'off_peak', calls: 1, usage: { promptTokens: 'x' } },
          },
          ...good.slice(1),
        ],
        `decompose pilot item ${IDS[0]!}: answer must be a turn`,
      ],
      [
        'judge',
        () => [{ ...good[0]!, judge: null }, ...good.slice(1)],
        `decompose pilot item ${IDS[0]!}: judge must be a turn when present`,
      ],
      [
        'foreign id',
        () => [{ ...good[0]!, id: 'zz' }, ...good.slice(1)],
        'decompose pilot item zz is not a target row',
      ],
      [
        'repeat',
        () => [good[0]!, good[0]!, ...good.slice(1)],
        `decompose pilot item ${IDS[0]!} repeats`,
      ],
      [
        'judge on unparseable',
        () => [{ ...good[0]!, answer: turn('  '), judge: turn('Yes') }, ...good.slice(1)],
        `decompose pilot item ${IDS[0]!}: a judge turn was recorded for an unparseable answer`,
      ],
    ];
    for (const [label, build, message] of cases) {
      await expect(
        buildDecomposeRecord(SPEC, TARGETS, FIXTURE_TEXT, build() as never, 'completed'),
        label,
      ).rejects.toThrow(message);
    }
  });

  it('refuses a target the fixture does not carry', async () => {
    const shortFixture = JSON.stringify(IDS.slice(0, 499).map((id) => lmeRow(id)));
    await expect(
      buildDecomposeRecord(
        { ...SPEC, fixtureSha256: sha(shortFixture) },
        TARGETS,
        shortFixture,
        rawAll(),
        'completed',
      ),
    ).rejects.toThrow(`decompose target ${IDS[499]!} is not in the fixture`);
  });

  it('prints deterministic lines for a complete and an incomplete record', async () => {
    const record = await buildDecomposeRecord(SPEC, TARGETS, FIXTURE_TEXT, rawAll(), 'completed');
    const lines = decomposeLines(record);
    expect(lines[0]).toBe(
      `[longmemeval-decompose-pilot] arm=${LME_DECOMPOSE_ARM} baseline=${LME_DECOMPOSE_BASELINE_ARM} model=deepseek-flash`,
    );
    expect(lines[1]).toContain('ceiling calls=1600 cny=6.00 cnyPerUsd=7.2');
    expect(lines[2]).toContain('planMaxTokens=384 planThinking=off answerMaxTokens=512');
    expect(lines[3]).toContain('total=500 wrong=60');
    expect(lines[4]).toContain('planned=500 dispatched=500 stop=completed');
    expect(lines[5]).toContain('plans=500 planEmpty=0 answers=500 judges=500');
    expect(lines[6]).toContain('correct=500 baselineCorrect=440 recovered=60 lost=0 net=60');
    expect(lines[7]).toContain('calls=1500 promptTokens=1500000');
    expect(lines[8]).toContain('ceilingRespected=true planComplete=true judgeComplete=true');
    expect(lines[9]).toContain('outcome=proceed');
    const empty = await buildDecomposeRecord(SPEC, TARGETS, FIXTURE_TEXT, [], 'cost-ceiling');
    expect(decomposeLines(empty).join('\n')).toContain('planComplete=false');
  });
});

describe('replayDecomposePilot', () => {
  it('rebuilds the record byte for byte from its replies', async () => {
    const record = await buildDecomposeRecord(SPEC, TARGETS, FIXTURE_TEXT, rawAll(), 'completed');
    const rebuilt = await replayDecomposePilot(record, TARGETS, FIXTURE_TEXT);
    expect(JSON.stringify(rebuilt)).toBe(JSON.stringify(record));
  });

  it('replays a record whose items carry no judge turn', async () => {
    const items = rawAll();
    delete (items[0] as Record<string, unknown>)['judge'];
    const record = await buildDecomposeRecord(SPEC, TARGETS, FIXTURE_TEXT, items, 'completed');
    const rebuilt = await replayDecomposePilot(record, TARGETS, FIXTURE_TEXT);
    expect(JSON.stringify(rebuilt)).toBe(JSON.stringify(record));
  });

  it('refuses a foreign schema, metric, target count, record hash or fixture hash', async () => {
    const record = await buildDecomposeRecord(SPEC, TARGETS, FIXTURE_TEXT, rawAll(), 'completed');
    const cases: readonly [string, Partial<DecomposeRecord>, string][] = [
      ['schema', { schema: 'other/1' as typeof LME_DECOMPOSE_SCHEMA }, 'decompose pilot record schema mismatch'],
      ['metric', { metric: 'other/1' as typeof LME_DECOMPOSE_METRIC }, 'decompose pilot record metric mismatch'],
      [
        'targets',
        { targets: { ...record.targets, total: 499 } },
        'decompose pilot record names 499 targets, the fixture 500',
      ],
      [
        'record hash',
        { targets: { ...record.targets, recordSha256: 'f'.repeat(64) } },
        'decompose pilot record targets a different R500 record',
      ],
      [
        'fixture hash',
        { fixture: { ...record.fixture, sha256: 'f'.repeat(64) } },
        'decompose pilot fixture does not match the record sha256',
      ],
    ];
    for (const [label, patch, message] of cases) {
      await expect(
        replayDecomposePilot({ ...record, ...patch }, TARGETS, FIXTURE_TEXT),
        label,
      ).rejects.toThrow(message);
    }
  });
});

type ProviderReply = { status?: number; body: Record<string, unknown> };

function successBody(content: string): ProviderReply {
  return {
    body: {
      choices: [{ message: { content } }],
      usage: {
        prompt_tokens: 1000,
        prompt_cache_hit_tokens: 100,
        completion_tokens: 200,
        total_tokens: 1200,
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
    maxCalls: 3000,
    endpoint: url,
    now: () => OFF_PEAK,
    sleep: async () => undefined,
    random: () => 0,
    ...overrides,
  });
}

function replyFor(prompt: string): ProviderReply {
  if (prompt.startsWith('You are preparing to answer')) return successBody('- 2023/05/10: 3 model kits');
  if (prompt.startsWith('I will give you')) return successBody('Yes');
  return successBody('3');
}

describe('paid pilot over a real loopback provider', () => {
  it('asks for a plan, answers from it, judges and then replays byte for byte', async () => {
    await withProvider(replyFor, async (url, prompts) => {
      const record = await runDecomposePilot({
        targets: TARGETS,
        fixtureText: FIXTURE_TEXT,
        client: clientAt(url),
        now: () => OFF_PEAK,
        model: 'deepseek-flash',
        ceiling: { calls: 1600, cny: 6 },
        targetsSha256: 'b'.repeat(64),
      });
      const plans = prompts.filter((prompt) => prompt.startsWith('You are preparing to answer'));
      const answers = prompts.filter((prompt) => prompt.startsWith('You are answering a question'));
      expect(plans).toHaveLength(500);
      expect(answers).toHaveLength(500);
      expect(prompts).toHaveLength(1500);
      expect(record.stop).toBe('completed');
      expect(record.dispatched).toBe(500);
      expect(record.totals.recovered).toBe(60);
      expect(record.totals.net).toBe(60);
      expect(record.verdict.outcome).toBe('proceed');
      expect(record.totals.cny).toBe(2.7576);
      expect(record.items[0]!.plan.promptSha256).toBe(sha(plans[0]!));
      expect(record.items[0]!.answer.promptSha256).toBe(sha(answers[0]!));
      const rebuilt = await replayDecomposePilot(record, TARGETS, FIXTURE_TEXT);
      expect(JSON.stringify(rebuilt)).toBe(JSON.stringify(record));
    });
  });

  it('stops at the call ceiling before the judge and keeps the answer-only item', async () => {
    await withProvider(replyFor, async (url) => {
      const record = await runDecomposePilot({
        targets: TARGETS,
        fixtureText: FIXTURE_TEXT,
        client: clientAt(url),
        now: () => OFF_PEAK,
        model: 'deepseek-flash',
        ceiling: { calls: 2, cny: 6 },
        targetsSha256: 'b'.repeat(64),
      });
      expect(record.stop).toBe('call-ceiling');
      expect(record.dispatched).toBe(1);
      expect(record.items[0]!.judge).toBeUndefined();
      expect(record.verdicts.judgeComplete).toBe(false);
      expect(record.verdict.outcome).toBe('incomplete');
    });
  });

  it('stops at a refused answer call without recording a half-answered task', async () => {
    await withProvider(replyFor, async (url) => {
      const record = await runDecomposePilot({
        targets: TARGETS,
        fixtureText: FIXTURE_TEXT,
        client: clientAt(url),
        now: () => OFF_PEAK,
        model: 'deepseek-flash',
        ceiling: { calls: 1, cny: 6 },
        targetsSha256: 'b'.repeat(64),
      });
      expect(record.stop).toBe('call-ceiling');
      expect(record.dispatched).toBe(0);
      expect(record.verdicts.planComplete).toBe(false);
    });
  });

  it('stops before the first call when the CNY ceiling refuses its worst case', async () => {
    await withProvider(replyFor, async (url, prompts) => {
      const record = await runDecomposePilot({
        targets: TARGETS,
        fixtureText: FIXTURE_TEXT,
        client: clientAt(url),
        now: () => OFF_PEAK,
        model: 'deepseek-flash',
        ceiling: { calls: 1600, cny: 0.000001 },
        targetsSha256: 'b'.repeat(64),
      });
      expect(prompts).toHaveLength(0);
      expect(record.stop).toBe('cost-ceiling');
      expect(record.dispatched).toBe(0);
      expect(record.totals.cny).toBe(0);
    });
  });

  it('treats the client budget refusal as a call ceiling and skips a judge for an empty answer', async () => {
    await withProvider(
      (prompt) => {
        if (prompt.startsWith('You are preparing to answer')) return successBody('- plan');
        if (prompt.startsWith('I will give you')) return successBody('Yes');
        return successBody('');
      },
      async (url, prompts) => {
        const record = await runDecomposePilot({
          targets: TARGETS,
          fixtureText: FIXTURE_TEXT,
          client: clientAt(url, { maxCalls: 2 }),
          now: () => OFF_PEAK,
          model: 'deepseek-flash',
          ceiling: { calls: 1600, cny: 6 },
          targetsSha256: 'b'.repeat(64),
        });
        expect(prompts).toHaveLength(2);
        expect(record.stop).toBe('call-ceiling');
        expect(record.dispatched).toBe(1);
        expect(record.items[0]!.parsed).toBe(false);
        expect(record.items[0]!.judge).toBeUndefined();
      },
    );
  });

  it('refuses a target that the fixture does not carry', async () => {
    const short = JSON.stringify(IDS.slice(0, 499).map((id) => lmeRow(id)));
    await withProvider(replyFor, async (url) => {
      await expect(
        runDecomposePilot({
          targets: TARGETS,
          fixtureText: short,
          client: clientAt(url),
          now: () => OFF_PEAK,
          model: 'deepseek-flash',
          ceiling: { calls: 1600, cny: 6 },
          targetsSha256: 'b'.repeat(64),
        }),
      ).rejects.toThrow(`decompose target ${IDS[499]!} is not in the fixture`);
    });
  });
});
