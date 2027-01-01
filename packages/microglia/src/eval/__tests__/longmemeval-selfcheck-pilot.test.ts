import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  LME_SELFCHECK_ARM,
  LME_SELFCHECK_BASELINE_ARM,
  LME_SELFCHECK_FIXTURE_SCHEMA,
  LME_SELFCHECK_METRIC,
  LME_SELFCHECK_REFUSAL,
  LME_SELFCHECK_SCHEMA,
  LME_SELFCHECK_TARGET_COUNT,
  LME_SELFCHECK_WRONG_COUNT,
  buildSelfCheckPrompt,
  buildSelfCheckRecord,
  checkSelfCheckTargets,
  deriveSelfCheckTargets,
  parseSelfCheckDecision,
  replaySelfCheckPilot,
  runSelfCheckPilot,
  selfCheckLines,
  type RawSelfCheckItem,
  type SelfCheckRecord,
  type SelfCheckTargets,
} from '../longmemeval-selfcheck-pilot.js';
import type { DispatchTurnInput } from '../memory-lane-dispatch.js';
import { longMemEvalJudgePrompt, longMemEvalTasks } from '../memory-lane-adapters.js';
import { LlmClient } from '../model-client.js';

const LEDGER = resolve(__dirname, '../../../../../eval/fixtures/longmemeval-residual-ledger.json');
const ledgerText = readFileSync(LEDGER, 'utf8');

function sha(text: string): string {
  return createHash('sha256').update(text, 'utf8').digest('hex');
}

const IDS = Array.from(
  { length: LME_SELFCHECK_TARGET_COUNT },
  (_, index) => `p-${String(index).padStart(2, '0')}`,
);

function targetsOf(): SelfCheckTargets {
  return {
    schema: LME_SELFCHECK_FIXTURE_SCHEMA,
    source: { ledger: 'eval/fixtures/x.json', ledgerSha256: 'a'.repeat(64), record: 'poc-x' },
    rows: IDS.map((id, index) => ({
      id,
      reason: index < 30 ? ('abstention' as const) : ('preference' as const),
      target: index < LME_SELFCHECK_WRONG_COUNT,
    })),
  };
}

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

function fixtureOf(ids: readonly string[] = IDS): string {
  return JSON.stringify(ids.map((id) => lmeRow(id)));
}

const FIXTURE_TEXT = fixtureOf();
const TARGETS = targetsOf();

function turn(reply: string, overrides: Partial<DispatchTurnInput> = {}): DispatchTurnInput {
  return {
    reply,
    usage: { promptTokens: 1000, cachedTokens: 100, completionTokens: 200 },
    band: 'off_peak',
    calls: 1,
    ...overrides,
  };
}

function rawItemYes(id: string, judge?: string): RawSelfCheckItem {
  return {
    id,
    selfCheck: turn('yes'),
    answer: turn('3'),
    ...(judge === undefined ? {} : { judge: turn(judge) }),
  };
}

function rawItems(options: { recovered?: number; lost?: number } = {}): RawSelfCheckItem[] {
  const recovered = options.recovered ?? 0;
  const lost = options.lost ?? 0;
  return IDS.map((id, index) => {
    const target = index < LME_SELFCHECK_WRONG_COUNT;
    const ok = target ? index < recovered : index >= LME_SELFCHECK_WRONG_COUNT + lost;
    return rawItemYes(id, ok ? 'Yes' : 'No');
  });
}

function specOf(overrides: Partial<{ calls: number; cny: number }> = {}) {
  return {
    model: 'deepseek-flash',
    ceiling: { calls: overrides.calls ?? 300, cny: overrides.cny ?? 10 },
    targetsSha256: 'b'.repeat(64),
    fixtureSha256: sha(FIXTURE_TEXT),
  };
}

describe('self-check prompt and decision parsing', () => {
  it('builds a deterministic prompt that carries the pack and the question and ends on Decision:', () => {
    const pack = '- [2023/05/10 (Wed) 10:00] user: I have worked on 3 model kits.';
    const prompt = buildSelfCheckPrompt('How many model kits have I worked on?', pack);
    expect(prompt).toBe(buildSelfCheckPrompt('How many model kits have I worked on?', pack));
    expect(prompt).toContain(pack);
    expect(prompt).toContain('Question: How many model kits have I worked on?');
    expect(prompt.endsWith('Decision:')).toBe(true);
    expect(prompt.split('\n').length).toBeGreaterThan(8);
    expect(prompt).toContain('Reply with exactly one word');
  });

  it('parses yes and no as whole words and treats anything else as unparsed', () => {
    expect(parseSelfCheckDecision('yes')).toBe('yes');
    expect(parseSelfCheckDecision('  YES.')).toBe('yes');
    expect(parseSelfCheckDecision('No.')).toBe('no');
    expect(parseSelfCheckDecision('no')).toBe('no');
    expect(parseSelfCheckDecision('no, the notes do not say')).toBe('no');
    expect(parseSelfCheckDecision('maybe')).toBe('unparsed');
    expect(parseSelfCheckDecision('not sure')).toBe('unparsed');
    expect(parseSelfCheckDecision('')).toBe('unparsed');
    expect(parseSelfCheckDecision('"yes"')).toBe('yes');
  });
});

describe('target derivation and validation', () => {
  it('derives the 60 abstention and preference rows of the committed R502 ledger in ledger order', () => {
    const targets = deriveSelfCheckTargets(JSON.parse(ledgerText) as unknown, sha(ledgerText));
    expect(targets.schema).toBe(LME_SELFCHECK_FIXTURE_SCHEMA);
    expect(targets.rows).toHaveLength(LME_SELFCHECK_TARGET_COUNT);
    expect(targets.rows[0]?.id).toBe('0862e8bf_abs');
    expect(targets.rows.filter((row) => row.reason === 'abstention')).toHaveLength(30);
    expect(targets.rows.filter((row) => row.reason === 'preference')).toHaveLength(30);
    expect(targets.rows.filter((row) => row.target)).toHaveLength(LME_SELFCHECK_WRONG_COUNT);
    expect(targets.rows.filter((row) => row.target && row.reason === 'abstention')).toHaveLength(6);
    expect(targets.rows.filter((row) => row.target && row.reason === 'preference')).toHaveLength(3);
    const wrongIds = targets.rows.filter((row) => row.target).map((row) => row.id);
    expect(wrongIds).toContain('031748ae_abs');
    expect(wrongIds).toContain('06f04340');
  });

  it('refuses a ledger that is not the registered shape', () => {
    expect(() => deriveSelfCheckTargets({ rows: 'x' }, 'a')).toThrow('rows array');
    expect(() => deriveSelfCheckTargets({ rows: [null] }, 'a')).toThrow('id and a treatment object');
    expect(() =>
      deriveSelfCheckTargets({ rows: [{ id: 'a', reason: 'abstention', treatment: {} }] }, 'a'),
    ).toThrow('no treatment correctness');
    const short = { rows: [{ id: 'a', reason: 'abstention', treatment: { correct: true } }] };
    expect(() => deriveSelfCheckTargets(short, 'a')).toThrow('must mark 60 abstention or preference rows, got 1');
    const rows = IDS.map((id) => ({ id, reason: 'abstention', treatment: { correct: true } }));
    expect(() => deriveSelfCheckTargets({ rows }, 'a')).toThrow('must mark 9 wrong abstention or preference rows, got 0');
  });

  it('accepts a valid fixture and refuses every damaged field', () => {
    expect(checkSelfCheckTargets(JSON.parse(JSON.stringify(targetsOf())) as unknown).rows).toHaveLength(60);
    expect(() => checkSelfCheckTargets(null)).toThrow('must be an object');
    expect(() => checkSelfCheckTargets({ ...targetsOf(), schema: 'x' })).toThrow('schema must be');
    expect(() =>
      checkSelfCheckTargets({ ...targetsOf(), source: { ledger: 'x', ledgerSha256: 'a' } }),
    ).toThrow('source must name ledger');
    expect(() => checkSelfCheckTargets({ ...targetsOf(), rows: 'x' })).toThrow('rows must be an array');
    expect(() => checkSelfCheckTargets({ ...targetsOf(), rows: targetsOf().rows.slice(0, 59) })).toThrow(
      'must number 60 rows',
    );
    const damaged = targetsOf();
    const row = (index: number, edit: Record<string, unknown>): unknown => ({
      ...targetsOf(),
      rows: (damaged.rows as unknown[]).map((entry, at) =>
        at === index ? { ...(entry as object), ...edit } : entry,
      ),
    });
    expect(() => checkSelfCheckTargets(row(0, { id: '' }))).toThrow('carry an id, a reason and a target flag');
    expect(() => checkSelfCheckTargets(row(0, { reason: 'tokenless' }))).toThrow(
      'carry an id, a reason and a target flag',
    );
    expect(() => checkSelfCheckTargets(row(0, { target: 'yes' }))).toThrow(
      'carry an id, a reason and a target flag',
    );
    expect(() => checkSelfCheckTargets(row(1, { id: IDS[0] }))).toThrow(`row ${IDS[0]} repeats`);
    expect(() => checkSelfCheckTargets(row(0, { target: false }))).toThrow('must mark 9 wrong targets, got 8');
    expect(() => checkSelfCheckTargets(row(0, { id: 7 }))).toThrow(
      'carry an id, a reason and a target flag',
    );
  });
});

describe('self-check pilot record', () => {
  it('builds the record from stored replies with recomputed packs, decisions and costs', async () => {
    const record = await buildSelfCheckRecord(specOf(), TARGETS, FIXTURE_TEXT, rawItems({ recovered: 9 }), 'completed');
    expect(record.schema).toBe(LME_SELFCHECK_SCHEMA);
    expect(record.metric).toBe(LME_SELFCHECK_METRIC);
    expect(record.arm).toBe(LME_SELFCHECK_ARM);
    expect(record.baseline).toEqual({ arm: LME_SELFCHECK_BASELINE_ARM, correct: 51, total: 60 });
    expect(record.targets.wrong).toBe(LME_SELFCHECK_WRONG_COUNT);
    expect(record.items).toHaveLength(60);
    expect(record.items[0]?.pack.rendered).toContain('I have worked on 3 model kits.');
    expect(record.items[0]?.selfCheck.promptSha256).toBe(
      sha(buildSelfCheckPrompt('How many model kits have I worked on?', record.items[0]!.pack.rendered)),
    );
    expect(record.items[0]?.decision).toBe('yes');
    expect(record.items[0]?.recovered).toBe(true);
    expect(record.items[9]?.lost).toBe(false);
    expect(record.totals.selfCheckYes).toBe(60);
    expect(record.totals.selfCheckNo).toBe(0);
    expect(record.totals.selfCheckUnparsed).toBe(0);
    expect(record.totals.answers).toBe(60);
    expect(record.totals.judgeCalls).toBe(60);
    expect(record.totals.calls).toBe(180);
    expect(record.totals.parsed).toBe(60);
    expect(record.totals.parseFailures).toBe(0);
    expect(record.totals.recovered).toBe(9);
    expect(record.totals.lost).toBe(0);
    expect(record.totals.net).toBe(9);
    expect(record.totals.cny).toBeCloseTo(record.totals.usd * 7.2, 3);
    expect(record.verdicts).toEqual({
      ceilingRespected: true,
      planComplete: true,
      judgeComplete: true,
      promptsHashed: true,
      targetsMatched: true,
      parseGuard: true,
    });
    expect(record.verdict.outcome).toBe('proceed');
    expect(record.verdict.projectedDeltaPp).toBe(1.8);
    expect(record.verdict.gate).toBe(8);
  });

  it('a declined self-check drops the answer, judges the fixed refusal and can recover a target', async () => {
    const raw = rawItems({ recovered: 0 }).map((item, index) =>
      index === 0
        ? { id: item.id, selfCheck: turn('no'), judge: turn('Yes') }
        : item,
    );
    const record = await buildSelfCheckRecord(specOf(), TARGETS, FIXTURE_TEXT, raw, 'completed');
    expect(record.items[0]?.decision).toBe('no');
    expect(record.items[0]?.answer).toBeUndefined();
    expect(record.items[0]?.judgeVerdict).toBe('yes');
    expect(record.items[0]?.recovered).toBe(true);
    const task = longMemEvalTasks(JSON.parse(FIXTURE_TEXT) as unknown)[0]!;
    expect(record.items[0]?.judge?.promptSha256).toBe(
      sha(longMemEvalJudgePrompt(task, { text: LME_SELFCHECK_REFUSAL })),
    );
    expect(record.totals.selfCheckNo).toBe(1);
    expect(record.totals.answers).toBe(59);
    expect(record.totals.calls).toBe(179);
    expect(record.totals.recovered).toBe(1);
    expect(record.totals.net).toBe(1);
    expect(record.verdict.outcome).toBe('retire');
  });

  it('an unparsed self-check falls back to the answer path and counts as unparsed', async () => {
    const raw = rawItems({ recovered: 9 }).map((item, index) =>
      index === 0 ? { ...item, selfCheck: turn('maybe') } : item,
    );
    const record = await buildSelfCheckRecord(specOf(), TARGETS, FIXTURE_TEXT, raw, 'completed');
    expect(record.items[0]?.decision).toBe('unparsed');
    expect(record.items[0]?.answer).toBeDefined();
    expect(record.items[0]?.judgeVerdict).toBe('yes');
    expect(record.totals.selfCheckUnparsed).toBe(1);
    expect(record.totals.answers).toBe(60);
    expect(record.verdict.outcome).toBe('proceed');
  });

  it('retires under the gate and reports the projection', async () => {
    const record = await buildSelfCheckRecord(specOf(), TARGETS, FIXTURE_TEXT, rawItems({ recovered: 7 }), 'completed');
    expect(record.totals.recovered).toBe(7);
    expect(record.totals.net).toBe(7);
    expect(record.verdict.outcome).toBe('retire');
    expect(record.verdict.projectedDeltaPp).toBe(1.4);
  });

  it('counts lost controls against the net and reports a negative projection', async () => {
    const record = await buildSelfCheckRecord(
      specOf(),
      TARGETS,
      FIXTURE_TEXT,
      rawItems({ recovered: 9, lost: 2 }),
      'completed',
    );
    expect(record.totals.recovered).toBe(9);
    expect(record.totals.lost).toBe(2);
    expect(record.totals.net).toBe(7);
    expect(record.items[9]?.lost).toBe(true);
    expect(record.verdict.outcome).toBe('retire');
    expect(record.verdict.projectedDeltaPp).toBe(1.4);
  });

  it('raises the parse guard when more than one answer is unparseable', async () => {
    const raw = rawItems({ recovered: 9 }).map((item, index) =>
      index < 2 ? { id: item.id, selfCheck: turn('yes'), answer: turn('') } : item,
    );
    const record = await buildSelfCheckRecord(specOf(), TARGETS, FIXTURE_TEXT, raw, 'completed');
    expect(record.totals.parseFailures).toBe(2);
    expect(record.totals.parsed).toBe(58);
    expect(record.verdicts.parseGuard).toBe(false);
    expect(record.verdict.outcome).toBe('parse_guard');
  });

  it('calls a run incomplete when the plan is short, the judge is missing or the ceiling is exceeded', async () => {
    const missingJudge = rawItems({ recovered: 9 }).map((item, index) =>
      index === 1 ? { ...item, judge: undefined } : item,
    );
    const first = await buildSelfCheckRecord(specOf(), TARGETS, FIXTURE_TEXT, missingJudge, 'completed');
    expect(first.verdicts.judgeComplete).toBe(false);
    expect(first.verdict.outcome).toBe('incomplete');
    const short = await buildSelfCheckRecord(
      specOf(),
      TARGETS,
      FIXTURE_TEXT,
      rawItems({ recovered: 9 }).slice(0, 5),
      'call-ceiling',
    );
    expect(short.verdicts.planComplete).toBe(false);
    expect(short.verdict.outcome).toBe('incomplete');
    const empty = await buildSelfCheckRecord(specOf(), TARGETS, FIXTURE_TEXT, [], 'cost-ceiling');
    expect(empty.dispatched).toBe(0);
    expect(empty.verdicts.judgeComplete).toBe(false);
    expect(empty.verdict.outcome).toBe('incomplete');
    const over = await buildSelfCheckRecord(
      specOf({ calls: 10, cny: 0.000001 }),
      TARGETS,
      FIXTURE_TEXT,
      rawItems({ recovered: 9 }),
      'completed',
    );
    expect(over.verdicts.ceilingRespected).toBe(false);
    expect(over.verdict.outcome).toBe('proceed');
  });

  it('refuses malformed raw items and any target or decision mismatch', async () => {
    await expect(
      buildSelfCheckRecord(
        specOf(),
        { ...TARGETS, rows: [...TARGETS.rows.slice(0, 59), { id: 'missing', reason: 'abstention', target: true }] },
        FIXTURE_TEXT,
        [],
        'completed',
      ),
    ).rejects.toThrow('target missing is not in the fixture');
    await expect(
      buildSelfCheckRecord(specOf(), TARGETS, FIXTURE_TEXT, [null as unknown as RawSelfCheckItem], 'completed'),
    ).rejects.toThrow('item must be an object');
    const first = rawItems({ recovered: 9 })[0]!;
    await expect(
      buildSelfCheckRecord(specOf(), TARGETS, FIXTURE_TEXT, [{ ...first, id: '' }], 'completed'),
    ).rejects.toThrow('must carry an id');
    await expect(
      buildSelfCheckRecord(
        specOf(),
        TARGETS,
        FIXTURE_TEXT,
        [{ ...first, selfCheck: 'yes' as unknown as DispatchTurnInput }],
        'completed',
      ),
    ).rejects.toThrow('selfCheck must be a turn');
    await expect(
      buildSelfCheckRecord(
        specOf(),
        TARGETS,
        FIXTURE_TEXT,
        [{ ...first, selfCheck: { ...turn('yes'), band: 'noon' as unknown as 'peak' } }],
        'completed',
      ),
    ).rejects.toThrow('selfCheck must be a turn');
    await expect(
      buildSelfCheckRecord(
        specOf(),
        TARGETS,
        FIXTURE_TEXT,
        [{ ...first, selfCheck: { ...turn('yes'), calls: 0 } }],
        'completed',
      ),
    ).rejects.toThrow('selfCheck must be a turn');
    await expect(
      buildSelfCheckRecord(
        specOf(),
        TARGETS,
        FIXTURE_TEXT,
        [{ ...first, selfCheck: { ...turn('yes'), reply: 4 as unknown as string } }],
        'completed',
      ),
    ).rejects.toThrow('selfCheck must be a turn');
    await expect(
      buildSelfCheckRecord(
        specOf(),
        TARGETS,
        FIXTURE_TEXT,
        [{ ...first, selfCheck: { ...turn('yes'), usage: null as unknown as DispatchTurnInput['usage'] } }],
        'completed',
      ),
    ).rejects.toThrow('selfCheck must be a turn');
    await expect(
      buildSelfCheckRecord(
        specOf(),
        TARGETS,
        FIXTURE_TEXT,
        [{ ...first, selfCheck: { ...turn('yes'), usage: { promptTokens: 1.5, cachedTokens: 0, completionTokens: 0 } } }],
        'completed',
      ),
    ).rejects.toThrow('selfCheck must be a turn');
    await expect(
      buildSelfCheckRecord(
        specOf(),
        TARGETS,
        FIXTURE_TEXT,
        [{ ...first, answer: null as unknown as DispatchTurnInput }],
        'completed',
      ),
    ).rejects.toThrow('answer must be a turn when present');
    await expect(
      buildSelfCheckRecord(
        specOf(),
        TARGETS,
        FIXTURE_TEXT,
        [{ ...first, judge: 'yes' as unknown as DispatchTurnInput }],
        'completed',
      ),
    ).rejects.toThrow('judge must be a turn when present');
    await expect(
      buildSelfCheckRecord(
        specOf(),
        TARGETS,
        FIXTURE_TEXT,
        [{ id: 'not-a-target', selfCheck: turn('yes'), answer: turn('3'), judge: turn('Yes') }],
        'completed',
      ),
    ).rejects.toThrow('item not-a-target is not a target row');
    await expect(
      buildSelfCheckRecord(specOf(), TARGETS, FIXTURE_TEXT, [first, first], 'completed'),
    ).rejects.toThrow('item p-00 repeats');
    await expect(
      buildSelfCheckRecord(
        specOf(),
        TARGETS,
        FIXTURE_TEXT,
        [{ id: first.id, selfCheck: turn('no'), answer: turn('3'), judge: turn('Yes') }],
        'completed',
      ),
    ).rejects.toThrow('a declined self-check carries no answer turn');
    await expect(
      buildSelfCheckRecord(
        specOf(),
        TARGETS,
        FIXTURE_TEXT,
        [{ id: first.id, selfCheck: turn('yes'), judge: turn('Yes') }],
        'completed',
      ),
    ).rejects.toThrow('self-check yes needs an answer turn');
    await expect(
      buildSelfCheckRecord(
        specOf(),
        TARGETS,
        FIXTURE_TEXT,
        [{ id: first.id, selfCheck: turn('maybe'), judge: turn('Yes') }],
        'completed',
      ),
    ).rejects.toThrow('self-check unparsed needs an answer turn');
    await expect(
      buildSelfCheckRecord(
        specOf(),
        TARGETS,
        FIXTURE_TEXT,
        [{ id: first.id, selfCheck: turn('yes'), answer: turn(''), judge: turn('Yes') }],
        'completed',
      ),
    ).rejects.toThrow('a judge turn was recorded for an unparseable answer');
  });

  it('replays a record from its replies and refuses every tampered field', async () => {
    const record = await buildSelfCheckRecord(specOf(), TARGETS, FIXTURE_TEXT, rawItems({ recovered: 9 }), 'completed');
    const rebuilt = await replaySelfCheckPilot(record, TARGETS, FIXTURE_TEXT);
    expect(JSON.stringify(rebuilt)).toBe(JSON.stringify(record));

    const tamper = (edit: (copy: SelfCheckRecord) => unknown): SelfCheckRecord => {
      const copy = JSON.parse(JSON.stringify(record)) as SelfCheckRecord;
      edit(copy);
      return copy;
    };
    const replyTampered = tamper((copy) => {
      (copy.items[0]!.selfCheck as { reply: string }).reply = 'maybe';
    });
    expect(JSON.stringify(await replaySelfCheckPilot(replyTampered, TARGETS, FIXTURE_TEXT))).not.toBe(
      JSON.stringify(replyTampered),
    );
    const packTampered = tamper((copy) => {
      (copy.items[0]!.pack as { rendered: string }).rendered = '- tampered';
    });
    expect(JSON.stringify(await replaySelfCheckPilot(packTampered, TARGETS, FIXTURE_TEXT))).not.toBe(
      JSON.stringify(packTampered),
    );
    await expect(
      replaySelfCheckPilot({ ...record, schema: 'x' }, TARGETS, FIXTURE_TEXT),
    ).rejects.toThrow('schema mismatch');
    await expect(
      replaySelfCheckPilot({ ...record, metric: 'x' as typeof record.metric }, TARGETS, FIXTURE_TEXT),
    ).rejects.toThrow('metric mismatch');
    await expect(
      replaySelfCheckPilot({ ...record, targets: { ...record.targets, total: 59 } }, TARGETS, FIXTURE_TEXT),
    ).rejects.toThrow('names 59 targets, the fixture 60');
    await expect(
      replaySelfCheckPilot(
        { ...record, targets: { ...record.targets, ledgerSha256: 'c'.repeat(64) } },
        TARGETS,
        FIXTURE_TEXT,
      ),
    ).rejects.toThrow('targets a different ledger');
    await expect(
      replaySelfCheckPilot(record, TARGETS, JSON.stringify([{ question_id: 'other' }])),
    ).rejects.toThrow('fixture does not match the record sha256');
  });

  it('replays a record whose declined item was cut before its judge call', async () => {
    const raw: RawSelfCheckItem[] = rawItems({ recovered: 0 }).map((item, index) =>
      index === 0 ? { id: item.id, selfCheck: turn('no') } : item,
    );
    const record = await buildSelfCheckRecord(specOf(), TARGETS, FIXTURE_TEXT, raw, 'call-ceiling');
    expect(record.items[0]?.answer).toBeUndefined();
    expect(record.items[0]?.judge).toBeUndefined();
    expect(record.verdicts.judgeComplete).toBe(false);
    const rebuilt = await replaySelfCheckPilot(record, TARGETS, FIXTURE_TEXT);
    expect(JSON.stringify(rebuilt)).toBe(JSON.stringify(record));
  });

  it('bills a peak-band turn in its own band', async () => {
    const raw = rawItems({ recovered: 9 }).map((item, index) =>
      index === 0 ? { ...item, selfCheck: turn('yes', { band: 'peak' }) } : item,
    );
    const record = await buildSelfCheckRecord(specOf(), TARGETS, FIXTURE_TEXT, raw, 'completed');
    expect(record.totals.cny).toBeGreaterThan(0);
    const rebuilt = await replaySelfCheckPilot(record, TARGETS, FIXTURE_TEXT);
    expect(JSON.stringify(rebuilt)).toBe(JSON.stringify(record));
  });

  it('prints one readback line per derived figure', async () => {
    const record = await buildSelfCheckRecord(specOf(), TARGETS, FIXTURE_TEXT, rawItems({ recovered: 9 }), 'completed');
    const lines = selfCheckLines(record);
    expect(lines).toHaveLength(10);
    expect(lines[0]).toContain('arm=cortex-notes-window-stem-time-budget48k-selfcheck-pilot');
    expect(lines[3]).toContain('total=60');
    expect(lines[3]).toContain('wrong=9');
    expect(lines[5]).toContain('yes=60');
    expect(lines[6]).toContain('recovered=9');
    expect(lines[6]).toContain('net=9');
    expect(lines[8]).toContain('planComplete=true');
    expect(lines[9]).toContain('verdict outcome=proceed');
    expect(lines[9]).toContain('gate=8');
    const missingJudge = rawItems({ recovered: 9 }).map((item, index) =>
      index === 1 ? { ...item, judge: undefined } : item,
    );
    const partial = await buildSelfCheckRecord(specOf(), TARGETS, FIXTURE_TEXT, missingJudge, 'completed');
    expect(selfCheckLines(partial).join('\n')).toContain('judgeComplete=false');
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
    maxCalls: 500,
    endpoint: url,
    now: () => OFF_PEAK,
    sleep: async () => undefined,
    random: () => 0,
    ...overrides,
  });
}

describe('paid pilot over a real loopback provider', () => {
  it('asks the support self-check, answers, judges and then replays byte for byte', async () => {
    await withProvider(
      (prompt) => {
        if (prompt.startsWith('You check whether')) return successBody('yes');
        if (prompt.startsWith('I will give you')) return successBody('Yes');
        return successBody('3');
      },
      async (url, prompts) => {
        const record = await runSelfCheckPilot({
          targets: TARGETS,
          fixtureText: FIXTURE_TEXT,
          client: clientAt(url),
          now: () => OFF_PEAK,
          model: 'deepseek-flash',
          ceiling: { calls: 300, cny: 10 },
          targetsSha256: 'b'.repeat(64),
        });
        expect(prompts.filter((prompt) => prompt.startsWith('You check whether'))).toHaveLength(60);
        expect(prompts).toHaveLength(60 + 60 + 60);
        expect(record.stop).toBe('completed');
        expect(record.dispatched).toBe(60);
        expect(record.totals.recovered).toBe(9);
        expect(record.totals.lost).toBe(0);
        expect(record.totals.net).toBe(9);
        expect(record.verdict.outcome).toBe('proceed');
        expect(record.items[0]?.pack.rendered).toContain('I have worked on 3 model kits.');
        expect(record.totals.cny).toBeCloseTo(record.totals.usd * 7.2, 3);
        const rebuilt = await replaySelfCheckPilot(record, TARGETS, FIXTURE_TEXT);
        expect(JSON.stringify(rebuilt)).toBe(JSON.stringify(record));
        const selfCheckPrompt = prompts.find((prompt) => prompt.startsWith('You check whether'))!;
        expect(record.items[0]?.selfCheck.promptSha256).toBe(sha(selfCheckPrompt));
      },
    );
  });

  it('judges the fixed refusal on a declined self-check without an answer call', async () => {
    await withProvider(
      (prompt) => {
        if (prompt.startsWith('You check whether')) return successBody('no');
        if (prompt.startsWith('I will give you')) return successBody('Yes');
        return successBody('3');
      },
      async (url, prompts) => {
        const record = await runSelfCheckPilot({
          targets: TARGETS,
          fixtureText: FIXTURE_TEXT,
          client: clientAt(url),
          now: () => OFF_PEAK,
          model: 'deepseek-flash',
          ceiling: { calls: 300, cny: 10 },
          targetsSha256: 'b'.repeat(64),
        });
        expect(prompts.filter((prompt) => prompt.startsWith('You check whether'))).toHaveLength(60);
        expect(prompts.filter((prompt) => prompt.startsWith('I will give you'))).toHaveLength(60);
        expect(prompts).toHaveLength(120);
        expect(prompts.some((prompt) => prompt.includes(LME_SELFCHECK_REFUSAL))).toBe(true);
        expect(record.totals.selfCheckNo).toBe(60);
        expect(record.totals.answers).toBe(0);
        expect(record.items[0]?.answer).toBeUndefined();
        expect(record.totals.recovered).toBe(9);
        expect(record.verdict.outcome).toBe('proceed');
      },
    );
  });

  it('falls back to the answer path on an unparsed self-check reply', async () => {
    await withProvider(
      (prompt) => {
        if (prompt.startsWith('You check whether')) return successBody('maybe');
        if (prompt.startsWith('I will give you')) return successBody('Yes');
        return successBody('3');
      },
      async (url, prompts) => {
        const record = await runSelfCheckPilot({
          targets: TARGETS,
          fixtureText: FIXTURE_TEXT,
          client: clientAt(url),
          now: () => OFF_PEAK,
          model: 'deepseek-flash',
          ceiling: { calls: 300, cny: 10 },
          targetsSha256: 'b'.repeat(64),
        });
        expect(prompts).toHaveLength(180);
        expect(record.items[0]?.decision).toBe('unparsed');
        expect(record.items[0]?.answer).toBeDefined();
        expect(record.totals.selfCheckUnparsed).toBe(60);
        expect(record.verdict.outcome).toBe('proceed');
      },
    );
  });

  it('stops at the call ceiling before the judge call and keeps the answer-only item', async () => {
    await withProvider(
      (prompt) => {
        if (prompt.startsWith('You check whether')) return successBody('yes');
        if (prompt.startsWith('I will give you')) return successBody('Yes');
        return successBody('3');
      },
      async (url) => {
        const record = await runSelfCheckPilot({
          targets: TARGETS,
          fixtureText: FIXTURE_TEXT,
          client: clientAt(url),
          now: () => OFF_PEAK,
          model: 'deepseek-flash',
          ceiling: { calls: 2, cny: 10 },
          targetsSha256: 'b'.repeat(64),
        });
        expect(record.stop).toBe('call-ceiling');
        expect(record.dispatched).toBe(1);
        expect(record.items[0]?.judge).toBeUndefined();
        expect(record.verdicts.judgeComplete).toBe(false);
        expect(record.verdict.outcome).toBe('incomplete');
      },
    );
  });

  it('stops at a declined self-check whose judge call was refused', async () => {
    await withProvider(
      (prompt) => {
        if (prompt.startsWith('You check whether')) return successBody('no');
        return successBody('Yes');
      },
      async (url) => {
        const record = await runSelfCheckPilot({
          targets: TARGETS,
          fixtureText: FIXTURE_TEXT,
          client: clientAt(url),
          now: () => OFF_PEAK,
          model: 'deepseek-flash',
          ceiling: { calls: 1, cny: 10 },
          targetsSha256: 'b'.repeat(64),
        });
        expect(record.stop).toBe('call-ceiling');
        expect(record.dispatched).toBe(1);
        expect(record.items[0]?.decision).toBe('no');
        expect(record.items[0]?.answer).toBeUndefined();
        expect(record.items[0]?.judge).toBeUndefined();
        expect(record.verdict.outcome).toBe('incomplete');
      },
    );
  });

  it('stops before the first call when the CNY ceiling refuses its worst case', async () => {
    await withProvider(
      () => successBody('unused'),
      async (url, prompts) => {
        const record = await runSelfCheckPilot({
          targets: TARGETS,
          fixtureText: FIXTURE_TEXT,
          client: clientAt(url),
          now: () => OFF_PEAK,
          model: 'deepseek-flash',
          ceiling: { calls: 300, cny: 0.000001 },
          targetsSha256: 'b'.repeat(64),
        });
        expect(prompts).toHaveLength(0);
        expect(record.stop).toBe('cost-ceiling');
        expect(record.dispatched).toBe(0);
        expect(record.totals.cny).toBe(0);
      },
    );
  });

  it('treats the client budget refusal as a call ceiling and skips a judge for an empty answer', async () => {
    await withProvider(
      (prompt) => {
        if (prompt.startsWith('You check whether')) return successBody('yes');
        if (prompt.startsWith('I will give you')) return successBody('Yes');
        return successBody('');
      },
      async (url, prompts) => {
        const record = await runSelfCheckPilot({
          targets: TARGETS,
          fixtureText: FIXTURE_TEXT,
          client: clientAt(url, { maxCalls: 2 }),
          now: () => OFF_PEAK,
          model: 'deepseek-flash',
          ceiling: { calls: 300, cny: 10 },
          targetsSha256: 'b'.repeat(64),
        });
        expect(prompts).toHaveLength(2);
        expect(record.stop).toBe('call-ceiling');
        expect(record.dispatched).toBe(1);
        expect(record.items[0]?.parsed).toBe(false);
        expect(record.items[0]?.judge).toBeUndefined();
      },
    );
  });

  it('stops at a refused answer call without recording a half-answered task', async () => {
    await withProvider(
      (prompt) => (prompt.startsWith('You check whether') ? successBody('yes') : successBody('3')),
      async (url) => {
        const record = await runSelfCheckPilot({
          targets: TARGETS,
          fixtureText: FIXTURE_TEXT,
          client: clientAt(url),
          now: () => OFF_PEAK,
          model: 'deepseek-flash',
          ceiling: { calls: 1, cny: 10 },
          targetsSha256: 'b'.repeat(64),
        });
        expect(record.stop).toBe('call-ceiling');
        expect(record.dispatched).toBe(0);
        expect(record.verdicts.planComplete).toBe(false);
      },
    );
  });

  it('refuses a target that the fixture does not carry', async () => {
    const short = fixtureOf(IDS.slice(0, 59));
    await withProvider(
      () => successBody('yes'),
      async (url) => {
        await expect(
          runSelfCheckPilot({
            targets: TARGETS,
            fixtureText: short,
            client: clientAt(url),
            now: () => OFF_PEAK,
            model: 'deepseek-flash',
            ceiling: { calls: 300, cny: 10 },
            targetsSha256: 'b'.repeat(64),
          }),
        ).rejects.toThrow(`self-check target ${IDS[59]!} is not in the fixture`);
      },
    );
  });
});
