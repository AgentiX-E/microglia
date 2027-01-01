import { createHash } from 'node:crypto';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { describe, expect, it } from 'vitest';
import {
  LME_STRONG_ARM,
  LME_STRONG_BASELINE_ARM,
  LME_STRONG_FIXTURE_SCHEMA,
  LME_STRONG_METRIC,
  LME_STRONG_SCHEMA,
  buildStrongRecord,
  checkStrongBaseline,
  checkStrongTargets,
  deriveStrongTargets,
  replayStrongPilot,
  runStrongPilot,
  strongLines,
  type StrongBaselineRecord,
  type StrongRecord,
  type StrongTargets,
} from '../longmemeval-strong-reader-pilot.js';
import type { DispatchTurnInput } from '../memory-lane-dispatch.js';
import { longMemEvalTasks, renderLongMemEvalPrompt } from '../memory-lane-adapters.js';
import { LlmClient } from '../model-client.js';

function sha(text: string): string {
  return createHash('sha256').update(text, 'utf8').digest('hex');
}

const IDS = Array.from({ length: 500 }, (_, index) => `s-${String(index).padStart(3, '0')}`);
/** 19 of the 60 baseline misses, in R500 record order, are the R515 comprehension population. */
const COMPREHENSION_INDICES = [
  0, 2, 4, 6, 8, 10, 12, 14, 16, 18, 20, 22, 24, 26, 28, 30, 32, 34, 36,
];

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
const TASKS = longMemEvalTasks(JSON.parse(FIXTURE_TEXT) as unknown);

function r500Of(): Record<string, unknown> {
  return {
    arm: LME_STRONG_BASELINE_ARM,
    items: IDS.map((id, index) => ({ id, correct: index >= 60 })),
  };
}

function anatomyOf(): Record<string, unknown> {
  return { rows: COMPREHENSION_INDICES.map((index) => ({ id: IDS[index]! })) };
}

function baselineOf(): StrongBaselineRecord {
  return {
    arm: LME_STRONG_BASELINE_ARM,
    items: IDS.map((id, index) => {
      const pack = { rendered: `notes for ${id}`, ids: [] as readonly string[] };
      const prompt = renderLongMemEvalPrompt(TASKS[index]!, pack, 'memory-only', 'plain');
      return { id, promptSha256: sha(prompt), pack };
    }),
  };
}

const TARGETS: StrongTargets = deriveStrongTargets(r500Of(), 'a'.repeat(64), anatomyOf(), 'c'.repeat(64));
const BASELINE = baselineOf();
const SPEC = {
  readerModel: 'deepseek-v4-pro',
  judgeModel: 'deepseek-flash',
  ceiling: { calls: 1100, cny: 100 },
  targetsSha256: 'b'.repeat(64),
  fixtureSha256: sha(FIXTURE_TEXT),
};

function turn(reply: string, overrides: Partial<DispatchTurnInput> = {}): DispatchTurnInput {
  return {
    reply,
    usage: { promptTokens: 10000, cachedTokens: 0, completionTokens: 300 },
    band: 'off_peak',
    calls: 1,
    ...overrides,
  };
}

function rawItem(
  id: string,
  overrides: Partial<{ answer: DispatchTurnInput; judge: DispatchTurnInput | undefined }> = {},
) {
  return {
    id,
    answer: overrides.answer ?? turn('3'),
    ...('judge' in overrides
      ? overrides.judge === undefined
        ? {}
        : { judge: overrides.judge }
      : { judge: turn('Yes') }),
  };
}

/** The first `prefix` targets in registered order (comprehension misses first). */
function rawAll(prefix = 500) {
  return TARGETS.rows.slice(0, prefix).map((row) => rawItem(row.id));
}

describe('deriveStrongTargets', () => {
  it('orders the 19 comprehension misses first, then the other 41 misses, then the 440 correct', () => {
    expect(TARGETS.schema).toBe(LME_STRONG_FIXTURE_SCHEMA);
    expect(TARGETS.source).toEqual({
      record: 'poc-memory-lane-full-lme-window-budget48k-r500',
      recordSha256: 'a'.repeat(64),
      arm: LME_STRONG_BASELINE_ARM,
      anatomy: 'poc-longmemeval-comprehension-anatomy-r515',
      anatomySha256: 'c'.repeat(64),
    });
    expect(TARGETS.rows).toHaveLength(500);
    expect(TARGETS.rows.filter((row) => row.comprehension)).toHaveLength(19);
    expect(TARGETS.rows.slice(0, 19).every((row) => row.comprehension)).toBe(true);
    expect(TARGETS.rows.slice(0, 19).every((row) => !row.baselineCorrect)).toBe(true);
    expect(TARGETS.rows.slice(19, 60).every((row) => !row.comprehension && !row.baselineCorrect)).toBe(
      true,
    );
    expect(TARGETS.rows.slice(60).every((row) => row.baselineCorrect)).toBe(true);
    expect(TARGETS.rows[0]).toEqual({ id: IDS[0], baselineCorrect: false, comprehension: true });
  });

  it('rejects malformed records and anatomy fixtures', () => {
    expect(() => deriveStrongTargets(null, 'x', anatomyOf(), 'y')).toThrow(
      'R500 record must carry an items array',
    );
    expect(() => deriveStrongTargets({ arm: 'other', items: [] }, 'x', anatomyOf(), 'y')).toThrow(
      `R500 record must be the ${LME_STRONG_BASELINE_ARM} arm`,
    );
    expect(() =>
      deriveStrongTargets({ arm: LME_STRONG_BASELINE_ARM, items: [null] }, 'x', anatomyOf(), 'y'),
    ).toThrow('R500 record item must carry an id and a correct boolean');
    const short = {
      arm: LME_STRONG_BASELINE_ARM,
      items: IDS.slice(0, 499).map((id) => ({ id, correct: true })),
    };
    expect(() => deriveStrongTargets(short, 'x', anatomyOf(), 'y')).toThrow(
      'R500 record must carry 500 items, got 499',
    );
    const allCorrect = {
      arm: LME_STRONG_BASELINE_ARM,
      items: IDS.map((id) => ({ id, correct: true })),
    };
    expect(() => deriveStrongTargets(allCorrect, 'x', anatomyOf(), 'y')).toThrow(
      'R500 record must mark 440 correct tasks, got 500',
    );
    expect(() => deriveStrongTargets(r500Of(), 'x', null, 'y')).toThrow(
      'R515 anatomy fixture must carry a rows array',
    );
    expect(() => deriveStrongTargets(r500Of(), 'x', { rows: [null] }, 'y')).toThrow(
      'R515 anatomy row must carry an id',
    );
    expect(() => deriveStrongTargets(r500Of(), 'x', { rows: [{ id: IDS[0] }] }, 'y')).toThrow(
      'R515 anatomy fixture must name 19 comprehension misses, got 1',
    );
    const foreign = {
      rows: COMPREHENSION_INDICES.slice(0, 18)
        .map((index) => ({ id: IDS[index]! }))
        .concat([{ id: 'missing' }]),
    };
    expect(() => deriveStrongTargets(r500Of(), 'x', foreign, 'y')).toThrow(
      'R515 comprehension miss missing is not a R500 task',
    );
    const rightOne = {
      rows: COMPREHENSION_INDICES.slice(0, 18)
        .map((index) => ({ id: IDS[index]! }))
        .concat([{ id: IDS[499]! }]),
    };
    expect(() => deriveStrongTargets(r500Of(), 'x', rightOne, 'y')).toThrow(
      `R515 comprehension miss ${IDS[499]!} was answered right in R500`,
    );
  });
});

describe('checkStrongTargets', () => {
  it('accepts a derived fixture round-tripped through JSON', () => {
    const checked = checkStrongTargets(JSON.parse(JSON.stringify(TARGETS)) as unknown);
    expect(checked).toEqual(TARGETS);
  });

  it('refuses a malformed, short, duplicated or misordered fixture', () => {
    const base = JSON.parse(JSON.stringify(TARGETS)) as Record<string, unknown>;
    const rows = base['rows'] as Record<string, unknown>[];
    expect(() => checkStrongTargets(null)).toThrow('strong-reader targets must be an object');
    expect(() => checkStrongTargets({ ...base, schema: 'other/1' })).toThrow(
      `strong-reader targets schema must be ${LME_STRONG_FIXTURE_SCHEMA}`,
    );
    expect(() => checkStrongTargets({ ...base, source: null })).toThrow(
      'strong-reader targets source must be an object',
    );
    expect(() =>
      checkStrongTargets({ ...base, source: { ...(base['source'] as object), anatomy: '' } }),
    ).toThrow('strong-reader targets source must name anatomy');
    expect(() => checkStrongTargets({ ...base, rows: null })).toThrow(
      'strong-reader targets rows must be an array',
    );
    expect(() => checkStrongTargets({ ...base, rows: rows.slice(0, 499) })).toThrow(
      'strong-reader targets must number 500 rows',
    );
    expect(() => checkStrongTargets({ ...base, rows: [null, ...rows.slice(1)] })).toThrow(
      'strong-reader targets row must carry an id, a baselineCorrect and a comprehension flag',
    );
    const dup = [rows[0], ...rows.slice(0, 499)];
    expect(() => checkStrongTargets({ ...base, rows: dup })).toThrow(
      `strong-reader targets row ${IDS[0]!} repeats`,
    );
    const oneCorrectFlipped = rows.map((row, index) =>
      index === 60 ? { ...row, baselineCorrect: false } : row,
    );
    expect(() => checkStrongTargets({ ...base, rows: oneCorrectFlipped })).toThrow(
      'strong-reader targets must mark 60 wrong tasks, got 61',
    );
    const extraFlag = rows.map((row, index) => (index === 60 ? { ...row, comprehension: true } : row));
    expect(() => checkStrongTargets({ ...base, rows: extraFlag })).toThrow(
      'strong-reader targets must mark 19 comprehension misses, got 20',
    );
    const misordered = [rows[19], rows[0], ...rows.slice(1, 19), ...rows.slice(20)];
    expect(() => checkStrongTargets({ ...base, rows: misordered })).toThrow(
      'strong-reader targets must order the 19 comprehension misses first',
    );
  });
});

describe('checkStrongBaseline', () => {
  it('accepts the R500 shape and refuses a bad arm, hash or pack', () => {
    const parsed = JSON.parse(
      JSON.stringify({
        arm: LME_STRONG_BASELINE_ARM,
        items: BASELINE.items.map((item) => ({
          id: item.id,
          promptSha256: item.promptSha256,
          pack: item.pack,
        })),
      }),
    ) as unknown;
    expect(checkStrongBaseline(parsed).items).toHaveLength(500);
    expect(() => checkStrongBaseline(null)).toThrow('baseline record must carry an items array');
    expect(() => checkStrongBaseline({ arm: 'other', items: [] })).toThrow(
      `baseline record must be the ${LME_STRONG_BASELINE_ARM} arm`,
    );
    expect(() => checkStrongBaseline({ arm: LME_STRONG_BASELINE_ARM, items: [null] })).toThrow(
      'baseline record item must carry an id and a 64-hex promptSha256',
    );
    expect(() =>
      checkStrongBaseline({ arm: LME_STRONG_BASELINE_ARM, items: [{ id: 'x', promptSha256: 'zz' }] }),
    ).toThrow('baseline record item must carry an id and a 64-hex promptSha256');
    expect(() =>
      checkStrongBaseline({
        arm: LME_STRONG_BASELINE_ARM,
        items: [{ id: 'x', promptSha256: 'a'.repeat(64), pack: {} }],
      }),
    ).toThrow('baseline record item x: pack must carry rendered and ids');
  });
});

describe('buildStrongRecord', () => {
  it('builds a complete paired record whose prompt hashes equal the R500 record', () => {
    const record = buildStrongRecord(SPEC, TARGETS, BASELINE, FIXTURE_TEXT, rawAll(), 'completed');
    expect(record.schema).toBe(LME_STRONG_SCHEMA);
    expect(record.metric).toBe(LME_STRONG_METRIC);
    expect(record.arm).toBe(LME_STRONG_ARM);
    expect(record.model).toBe('deepseek-v4-pro');
    expect(record.judgeModel).toBe('deepseek-flash');
    expect(record.dispatched).toBe(500);
    expect(record.items[0]!.answer.promptSha256).toBe(BASELINE.items[0]!.promptSha256);
    expect(record.totals.recovered).toBe(60);
    expect(record.totals.lost).toBe(0);
    expect(record.totals.net).toBe(60);
    expect(record.verdict.probeTasks).toBe(19);
    expect(record.verdict.probeRecovered).toBe(19);
    expect(record.verdict.outcome).toBe('proceed');
    expect(record.verdicts.ceilingRespected).toBe(true);
    expect(record.verdicts.promptsMatchBaseline).toBe(true);
    expect(record.verdicts.probeComplete).toBe(true);
    expect(record.verdict.projectedFullCny).toBeGreaterThan(0);
    expect(strongLines(record).join('\n')).toContain('outcome=proceed');
    expect(strongLines(record).join('\n')).toContain('promptsMatchBaseline=true');
  });

  it('counts recoveries and losses per task against the R500 baseline', () => {
    const raw = TARGETS.rows.map((row) =>
      rawItem(row.id, { judge: turn(row.comprehension ? 'Yes' : 'No') }),
    );
    const record = buildStrongRecord(SPEC, TARGETS, BASELINE, FIXTURE_TEXT, raw, 'completed');
    expect(record.totals.recovered).toBe(19);
    expect(record.totals.lost).toBe(440);
    expect(record.totals.net).toBe(-421);
    expect(record.verdict.outcome).toBe('retire');
  });

  it('refuses prompt bytes that drifted from the R500 record', () => {
    const drifted: StrongBaselineRecord = {
      arm: LME_STRONG_BASELINE_ARM,
      items: BASELINE.items.map((item, index) =>
        index === 0 ? { ...item, promptSha256: 'f'.repeat(64) } : item,
      ),
    };
    expect(() =>
      buildStrongRecord(SPEC, TARGETS, drifted, FIXTURE_TEXT, rawAll(), 'completed'),
    ).toThrow(`strong-reader item ${IDS[0]!}: prompt bytes drifted from the R500 record`);
  });

  it('refuses a missing baseline item, a foreign item, a repeated item and a judge on an empty reply', () => {
    const missing: StrongBaselineRecord = {
      arm: LME_STRONG_BASELINE_ARM,
      items: BASELINE.items.filter((item) => item.id !== IDS[0]),
    };
    expect(() =>
      buildStrongRecord(SPEC, TARGETS, missing, FIXTURE_TEXT, rawAll(), 'completed'),
    ).toThrow(`strong-reader target ${IDS[0]!} is missing from the R500 record`);
    expect(() =>
      buildStrongRecord(SPEC, TARGETS, BASELINE, FIXTURE_TEXT, [rawItem('foreign')], 'completed'),
    ).toThrow('strong-reader item foreign is not a target row');
    expect(() =>
      buildStrongRecord(
        SPEC,
        TARGETS,
        BASELINE,
        FIXTURE_TEXT,
        [rawItem(IDS[0]!), rawItem(IDS[0]!)],
        'completed',
      ),
    ).toThrow(`strong-reader item ${IDS[0]!} repeats`);
    expect(() =>
      buildStrongRecord(
        SPEC,
        TARGETS,
        BASELINE,
        FIXTURE_TEXT,
        [rawItem(IDS[0]!, { answer: turn(''), judge: turn('Yes') })],
        'completed',
      ),
    ).toThrow(`strong-reader item ${IDS[0]!}: a judge turn was recorded for an unparseable answer`);
  });

  it('validates the raw item shape', () => {
    const cases: readonly [unknown, string][] = [
      [null, 'strong-reader item must be an object'],
      [{ answer: turn('3') }, 'strong-reader item must carry an id'],
      [{ id: IDS[0], answer: null }, `strong-reader item ${IDS[0]!}: answer must be a turn`],
      [
        { id: IDS[0], answer: turn('3'), judge: { reply: 'Yes' } },
        `strong-reader item ${IDS[0]!}: judge must be a turn when present`,
      ],
      [
        { id: IDS[0], answer: turn('3'), judge: { ...turn('Yes'), reply: 7 } },
        `strong-reader item ${IDS[0]!}: judge must be a turn when present`,
      ],
      [
        { id: IDS[0], answer: { ...turn('3'), band: 'noon' } },
        `strong-reader item ${IDS[0]!}: answer must be a turn`,
      ],
      [
        { id: IDS[0], answer: { ...turn('3'), calls: 0 } },
        `strong-reader item ${IDS[0]!}: answer must be a turn`,
      ],
      [
        {
          id: IDS[0],
          answer: { ...turn('3'), usage: { promptTokens: 1.5, cachedTokens: 0, completionTokens: 0 } },
        },
        `strong-reader item ${IDS[0]!}: answer must be a turn`,
      ],
    ];
    for (const [item, message] of cases) {
      expect(
        () => buildStrongRecord(SPEC, TARGETS, BASELINE, FIXTURE_TEXT, [item as never], 'completed'),
        message,
      ).toThrow(message);
    }
  });

  it('tolerates one empty reply and fails the parse guard at two', () => {
    const one = TARGETS.rows.map((row, index) =>
      rawItem(row.id, index === 0 ? { answer: turn(''), judge: undefined } : {}),
    );
    const record = buildStrongRecord(SPEC, TARGETS, BASELINE, FIXTURE_TEXT, one, 'completed');
    expect(record.totals.parseFailures).toBe(1);
    expect(record.items[0]!.parsed).toBe(false);
    expect(record.items[0]!.judge).toBeUndefined();
    expect(record.verdicts.parseGuard).toBe(true);
    expect(record.verdicts.judgeComplete).toBe(true);
    const two = TARGETS.rows.map((row, index) =>
      rawItem(row.id, index < 2 ? { answer: turn(''), judge: undefined } : {}),
    );
    const guarded = buildStrongRecord(SPEC, TARGETS, BASELINE, FIXTURE_TEXT, two, 'completed');
    expect(guarded.verdicts.parseGuard).toBe(false);
    expect(guarded.verdict.outcome).toBe('incomplete');
  });

  it('reports probe-alive and probe-dead when a ceiling stops the run after the probe', () => {
    const alive = buildStrongRecord(SPEC, TARGETS, BASELINE, FIXTURE_TEXT, rawAll(19), 'call-ceiling');
    expect(alive.stop).toBe('call-ceiling');
    expect(alive.verdicts.probeComplete).toBe(true);
    expect(alive.verdicts.planComplete).toBe(false);
    expect(alive.verdict.probeRecovered).toBe(19);
    expect(alive.verdict.outcome).toBe('probe-alive');
    const dead = buildStrongRecord(
      SPEC,
      TARGETS,
      BASELINE,
      FIXTURE_TEXT,
      TARGETS.rows.slice(0, 19).map((row) => rawItem(row.id, { judge: turn('No') })),
      'projection-ceiling',
    );
    expect(dead.verdict.probeRecovered).toBe(0);
    expect(dead.verdict.outcome).toBe('probe-dead');
  });

  it('reports incomplete when the probe itself is incomplete', () => {
    const record = buildStrongRecord(SPEC, TARGETS, BASELINE, FIXTURE_TEXT, rawAll(10), 'cost-ceiling');
    expect(record.verdicts.probeComplete).toBe(false);
    expect(record.verdict.outcome).toBe('incomplete');
    const half = buildStrongRecord(SPEC, TARGETS, BASELINE, FIXTURE_TEXT, rawAll(19), 'completed');
    expect(half.verdicts.planComplete).toBe(false);
    expect(half.verdict.outcome).toBe('incomplete');
    const noJudge = buildStrongRecord(
      SPEC,
      TARGETS,
      BASELINE,
      FIXTURE_TEXT,
      [rawItem(IDS[0]!, { judge: undefined })],
      'call-ceiling',
    );
    expect(noJudge.verdicts.judgeComplete).toBe(false);
    expect(noJudge.verdict.outcome).toBe('incomplete');
    const empty = buildStrongRecord(SPEC, TARGETS, BASELINE, FIXTURE_TEXT, [], 'cost-ceiling');
    expect(empty.verdicts.judgeComplete).toBe(false);
    expect(empty.verdicts.promptsHashed).toBe(false);
    expect(empty.verdicts.promptsMatchBaseline).toBe(false);
    expect(empty.verdict.projectedFullCny).toBe(0);
    expect(empty.verdict.outcome).toBe('incomplete');
    expect(strongLines(empty).join('\n')).toContain('judgeComplete=false');
  });

  it('prices the two models apart and keeps a peak band separate from off-peak', () => {
    const offPeak = buildStrongRecord(SPEC, TARGETS, BASELINE, FIXTURE_TEXT, rawAll(1), 'completed');
    const peak = buildStrongRecord(
      SPEC,
      TARGETS,
      BASELINE,
      FIXTURE_TEXT,
      [
        rawItem(IDS[0]!, {
          answer: turn('3', { band: 'peak' }),
          judge: turn('Yes', { band: 'peak' }),
        }),
      ],
      'completed',
    );
    expect(peak.totals.cny).toBeGreaterThan(offPeak.totals.cny);
    expect(offPeak.totals.promptTokens).toBe(20000);
    expect(offPeak.totals.completionTokens).toBe(600);
    expect(offPeak.totals.cny).toBe(0.0641);
  });

  it('refuses a target that the fixture, or the baseline, does not carry', () => {
    const shortFixture = JSON.stringify(IDS.slice(0, 499).map((id) => lmeRow(id)));
    expect(() =>
      buildStrongRecord(SPEC, TARGETS, BASELINE, shortFixture, rawAll(1), 'completed'),
    ).toThrow(`strong-reader target ${IDS[499]!} is not in the fixture`);
    const partial: StrongBaselineRecord = {
      arm: LME_STRONG_BASELINE_ARM,
      items: BASELINE.items.slice(0, 499),
    };
    expect(() =>
      buildStrongRecord(SPEC, TARGETS, partial, FIXTURE_TEXT, rawAll(1), 'completed'),
    ).toThrow(`strong-reader target ${IDS[499]!} is missing from the R500 record`);
  });
});

describe('replayStrongPilot', () => {
  it('replays a complete record byte for byte and refuses drift', () => {
    const record = buildStrongRecord(SPEC, TARGETS, BASELINE, FIXTURE_TEXT, rawAll(), 'completed');
    const rebuilt = replayStrongPilot(record, TARGETS, BASELINE, FIXTURE_TEXT);
    expect(JSON.stringify(rebuilt)).toBe(JSON.stringify(record));
    const items = rawAll();
    delete (items[0] as Record<string, unknown>)['judge'];
    const noJudge = buildStrongRecord(SPEC, TARGETS, BASELINE, FIXTURE_TEXT, items, 'completed');
    expect(JSON.stringify(replayStrongPilot(noJudge, TARGETS, BASELINE, FIXTURE_TEXT))).toBe(
      JSON.stringify(noJudge),
    );
    const cases: readonly [string, Partial<StrongRecord>, string][] = [
      ['schema', { schema: 'other/1' as typeof LME_STRONG_SCHEMA }, 'strong-reader record schema mismatch'],
      [
        'metric',
        { metric: 'other/1' as typeof LME_STRONG_METRIC },
        'strong-reader record metric mismatch',
      ],
      [
        'targets',
        { targets: { ...record.targets, total: 499 } },
        'strong-reader record names 499 targets, the fixture 500',
      ],
      [
        'record hash',
        { targets: { ...record.targets, recordSha256: 'f'.repeat(64) } },
        'strong-reader record targets a different R500 record',
      ],
      [
        'fixture hash',
        { fixture: { ...record.fixture, sha256: 'f'.repeat(64) } },
        'strong-reader fixture does not match the record sha256',
      ],
    ];
    for (const [label, patch, message] of cases) {
      expect(
        () => replayStrongPilot({ ...record, ...patch }, TARGETS, BASELINE, FIXTURE_TEXT),
        label,
      ).toThrow(message);
    }
  });
});

type ProviderReply = { status?: number; body: Record<string, unknown> };

function successBody(
  content: string,
  usage: { promptTokens: number; cachedTokens: number; completionTokens: number },
): ProviderReply {
  return {
    body: {
      choices: [{ message: { content } }],
      usage: {
        prompt_tokens: usage.promptTokens,
        prompt_cache_hit_tokens: usage.cachedTokens,
        completion_tokens: usage.completionTokens,
        total_tokens: usage.promptTokens + usage.completionTokens,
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
    let body = '';
    req.on('data', (chunk: Buffer) => {
      body += String(chunk);
    });
    req.on('end', () => {
      const parsed = JSON.parse(body) as { messages: { content: string }[] };
      const prompt = parsed.messages[0]?.content ?? '';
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

function clientAt(
  url: string,
  model: string,
  overrides: Partial<ConstructorParameters<typeof LlmClient>[0]> = {},
): LlmClient {
  return new LlmClient({
    apiKey: 'test-key',
    model,
    maxCalls: 3000,
    endpoint: url,
    now: () => OFF_PEAK,
    sleep: async () => undefined,
    random: () => 0,
    ...overrides,
  });
}

/** Answers cost the R500 prompt size; the judge prompt is ~200 tokens, as in the R500 record. */
function replyFor(prompt: string, cachedTokens = 0): ProviderReply {
  if (prompt.startsWith('I will give you')) {
    return successBody('Yes', { promptTokens: 200, cachedTokens: 0, completionTokens: 1 });
  }
  return successBody('3', { promptTokens: 10000, cachedTokens, completionTokens: 300 });
}

function runOptions(url: string, ceiling: { calls: number; cny: number }, clientOverrides = {}) {
  return {
    targets: TARGETS,
    baseline: BASELINE,
    fixtureText: FIXTURE_TEXT,
    reader: clientAt(url, 'deepseek-v4-pro', clientOverrides),
    judge: clientAt(url, 'deepseek-flash', clientOverrides),
    now: () => OFF_PEAK,
    readerModel: 'deepseek-v4-pro',
    judgeModel: 'deepseek-flash',
    ceiling,
    targetsSha256: 'b'.repeat(64),
  };
}

describe('paid pilot over a real loopback provider', () => {
  it('answers with the R500 prompt bytes, judges and then replays byte for byte', async () => {
    await withProvider(
      (prompt) => replyFor(prompt, 6000),
      async (url, prompts) => {
        const record = await runStrongPilot(runOptions(url, { calls: 1100, cny: 13 }));
        const answers = prompts.filter((prompt) => prompt.startsWith('You are answering a question'));
        const judges = prompts.filter((prompt) => prompt.startsWith('I will give you'));
        expect(answers).toHaveLength(500);
        expect(judges).toHaveLength(500);
        expect(prompts).toHaveLength(1000);
        expect(record.stop).toBe('completed');
        expect(record.dispatched).toBe(500);
        expect(record.totals.recovered).toBe(60);
        expect(record.totals.net).toBe(60);
        expect(record.totals.cachedTokens).toBe(6000 * 500);
        expect(record.verdict.outcome).toBe('proceed');
        expect(record.verdict.projectedFullCny).toBeLessThan(13);
        expect(record.items[0]!.answer.promptSha256).toBe(sha(answers[0]!));
        expect(record.items[0]!.answer.promptSha256).toBe(BASELINE.items[0]!.promptSha256);
        expect(record.items[0]!.judge!.promptSha256).toBe(sha(judges[0]!));
        const rebuilt = replayStrongPilot(record, TARGETS, BASELINE, FIXTURE_TEXT);
        expect(JSON.stringify(rebuilt)).toBe(JSON.stringify(record));
      },
    );
  });

  it('trips the projection fuse at 20 tasks when the new model draws no cache', async () => {
    await withProvider(
      (prompt) => replyFor(prompt, 0),
      async (url, prompts) => {
        const record = await runStrongPilot(runOptions(url, { calls: 1100, cny: 13 }));
        expect(record.stop).toBe('projection-ceiling');
        expect(record.dispatched).toBe(20);
        expect(prompts).toHaveLength(40);
        expect(record.totals.calls).toBe(40);
        expect(record.totals.cachedTokens).toBe(0);
        expect(record.verdicts.probeComplete).toBe(true);
        expect(record.verdict.probeRecovered).toBe(19);
        expect(record.verdict.outcome).toBe('probe-alive');
        expect(record.verdict.projectedFullCny).toBeGreaterThan(13);
        expect(record.totals.cny).toBeLessThan(13);
      },
    );
  });

  it('stops at the call ceiling and at the cost ceiling before a call it cannot afford', async () => {
    await withProvider(
      (prompt) => replyFor(prompt, 6000),
      async (url, prompts) => {
        const record = await runStrongPilot(runOptions(url, { calls: 2, cny: 13 }));
        expect(record.stop).toBe('call-ceiling');
        expect(record.dispatched).toBe(1);
        expect(prompts).toHaveLength(2);
        expect(record.verdict.outcome).toBe('incomplete');
      },
    );
    await withProvider(
      (prompt) => replyFor(prompt, 6000),
      async (url, prompts) => {
        const record = await runStrongPilot(runOptions(url, { calls: 1100, cny: 0.000001 }));
        expect(record.stop).toBe('cost-ceiling');
        expect(record.dispatched).toBe(0);
        expect(prompts).toHaveLength(0);
      },
    );
  });

  it('records an answer without a judge when the call ceiling stops before judging', async () => {
    await withProvider(
      (prompt) => replyFor(prompt, 6000),
      async (url, prompts) => {
        const record = await runStrongPilot(runOptions(url, { calls: 1, cny: 13 }));
        expect(record.stop).toBe('call-ceiling');
        expect(record.dispatched).toBe(1);
        expect(prompts).toHaveLength(1);
        expect(record.items[0]!.parsed).toBe(true);
        expect(record.items[0]!.judge).toBeUndefined();
        expect(record.verdicts.judgeComplete).toBe(false);
      },
    );
  });

  it('skips the judge call for an empty reply and keeps the item', async () => {
    await withProvider(
      (prompt) =>
        prompt.startsWith('I will give you')
          ? successBody('Yes', { promptTokens: 200, cachedTokens: 0, completionTokens: 1 })
          : successBody('', { promptTokens: 6000, cachedTokens: 6000, completionTokens: 0 }),
      async (url, prompts) => {
        const record = await runStrongPilot(runOptions(url, { calls: 1100, cny: 1000 }));
        expect(record.dispatched).toBe(500);
        expect(prompts).toHaveLength(500);
        expect(record.totals.parseFailures).toBe(500);
        expect(record.totals.judgeCalls).toBe(0);
        expect(record.verdicts.parseGuard).toBe(false);
        expect(record.verdict.outcome).toBe('incomplete');
      },
    );
  });

  it('refuses a target the fixture or the R500 record does not carry', async () => {
    const shortFixture = JSON.stringify(IDS.slice(0, 499).map((id) => lmeRow(id)));
    await withProvider(
      (prompt) => replyFor(prompt, 6000),
      async (url) => {
        await expect(
          runStrongPilot({ ...runOptions(url, { calls: 1100, cny: 13 }), fixtureText: shortFixture }),
        ).rejects.toThrow(`strong-reader target ${IDS[499]!} is not in the fixture`);
        await expect(
          runStrongPilot({
            ...runOptions(url, { calls: 1100, cny: 13 }),
            baseline: { arm: LME_STRONG_BASELINE_ARM, items: BASELINE.items.slice(0, 499) },
          }),
        ).rejects.toThrow(`strong-reader target ${IDS[499]!} is missing from the R500 record`);
      },
    );
  });

  it('treats a client budget refusal as a call ceiling on the first call', async () => {
    await withProvider(
      (prompt) => replyFor(prompt, 6000),
      async (url, prompts) => {
        const record = await runStrongPilot({
          ...runOptions(url, { calls: 1100, cny: 1000 }),
          reader: clientAt(url, 'deepseek-v4-pro', { maxCalls: 0 }),
        });
        expect(prompts).toHaveLength(0);
        expect(record.stop).toBe('call-ceiling');
        expect(record.dispatched).toBe(0);
      },
    );
  });
});
