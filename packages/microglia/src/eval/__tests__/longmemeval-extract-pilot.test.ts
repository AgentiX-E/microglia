import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  LME_EXTRACT_ARM,
  LME_EXTRACT_BASELINE_ARM,
  LME_EXTRACT_FIXTURE_SCHEMA,
  LME_EXTRACT_LIMITATIONS,
  LME_EXTRACT_MAX_TOKENS,
  LME_EXTRACT_METRIC,
  LME_EXTRACT_PARSE_FAILURE_LIMIT,
  LME_EXTRACT_RECOVERY_GATE,
  LME_EXTRACT_SCHEMA,
  LME_EXTRACT_TARGET_COUNT,
  buildExtractPilotRecord,
  buildSessionExtractPrompt,
  checkExtractTargets,
  deriveExtractTargets,
  extractNoteId,
  extractNoteItems,
  extractPilotLines,
  parseExtractedNotes,
  replayExtractPilot,
  runExtractPilot,
  type ExtractPilotRecord,
  type ExtractTargets,
  type RawExtractItem,
} from '../longmemeval-extract-pilot.js';
import type { DispatchTurnInput } from '../memory-lane-dispatch.js';
import { longMemEvalTasks } from '../memory-lane-adapters.js';
import { LlmClient } from '../model-client.js';

const LEDGER = resolve(__dirname, '../../../../../eval/fixtures/longmemeval-residual-ledger.json');
const ledgerText = readFileSync(LEDGER, 'utf8');

function sha(text: string): string {
  return createHash('sha256').update(text, 'utf8').digest('hex');
}

const IDS = Array.from({ length: LME_EXTRACT_TARGET_COUNT }, (_, index) => `p-${String(index).padStart(2, '0')}`);

function classOf(index: number): 'truncated' | 'numeric' | 'unretGold' {
  if (index < 10) return 'truncated';
  return index < 20 ? 'numeric' : 'unretGold';
}

function targetsOf(): ExtractTargets {
  return {
    schema: LME_EXTRACT_FIXTURE_SCHEMA,
    source: { ledger: 'eval/fixtures/x.json', ledgerSha256: 'a'.repeat(64), record: 'poc-x' },
    ids: IDS,
    classes: Object.fromEntries(IDS.map((id, index) => [id, classOf(index)])),
  };
}

function lmeRow(id: string, sessions: readonly string[][]): Record<string, unknown> {
  return {
    question_id: id,
    question_type: 'multi-session',
    question: 'How many model kits have I worked on?',
    answer: '3',
    question_date: '2023/06/01 (Thu) 10:00',
    haystack_dates: sessions.map((_, index) => `2023/05/${String(10 + index)} (Wed) 10:00`),
    haystack_session_ids: sessions.map((_, index) => `s-${String(index)}`),
    haystack_sessions: sessions.map((turns) =>
      turns.map((content) => ({ role: 'user', content })),
    ),
    answer_session_ids: ['s-0'],
  };
}

function fixtureOf(sessionCount: (index: number) => number = () => 1): string {
  const rows = IDS.map((id, index) =>
    lmeRow(
      id,
      Array.from({ length: sessionCount(index) }, (_, session) => [
        `Session ${String(session)}: I have worked on ${String(index + 1)} model kits.`,
      ]),
    ),
  );
  return JSON.stringify(rows);
}

const FIXTURE_TEXT = fixtureOf((index) => (index === 0 ? 2 : 1));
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

function rawItem(
  id: string,
  extraction: readonly string[],
  answer: string,
  judge?: string,
): RawExtractItem {
  return {
    id,
    extraction: extraction.map((reply) => turn(reply)),
    answer: turn(answer),
    ...(judge === undefined ? {} : { judge: turn(judge) }),
  };
}

function rawItems(recovered: number, unparsed = 0): RawExtractItem[] {
  return IDS.map((id, index) => {
    const sessions = index === 0 ? 2 : 1;
    const extraction = Array.from({ length: sessions }, () => '2023-05-10: The user has 3 model kits.');
    const answer = index < unparsed ? '' : '3';
    return rawItem(id, extraction, answer, index < unparsed ? undefined : index < recovered ? 'Yes' : 'No');
  });
}

function specOf(overrides: Partial<{ calls: number; cny: number }> = {}) {
  return {
    model: 'deepseek-flash',
    ceiling: { calls: overrides.calls ?? 200, cny: overrides.cny ?? 10 },
    targetsSha256: 'b'.repeat(64),
    fixtureSha256: sha(FIXTURE_TEXT),
  };
}

describe('session extraction prompt and notes', () => {
  it('builds a deterministic prompt that carries the dated session and the output contract', () => {
    const statement = '[2023/05/19 (Fri) 10:00] (s1) user: I ordered a green tea.';
    const prompt = buildSessionExtractPrompt(statement);
    expect(prompt).toBe(buildSessionExtractPrompt(statement));
    expect(prompt).toContain(statement);
    expect(prompt).toContain('YYYY-MM-DD');
    expect(prompt.endsWith('Facts:')).toBe(true);
    expect(prompt.split('\n').length).toBeGreaterThan(10);
  });

  it('parses notes through wrappers, drops NONE and duplicates, and keeps order', () => {
    const reply = [
      '```',
      '- 2023-05-19: The user ordered a green tea.',
      '1. 2023-05-20: The user bought 3 model kits.',
      '* 2023-05-19: The user ordered a green tea.',
      '',
      '  **2023-05-21: The user lives in Lisbon.**  ',
      'NONE',
      'none.',
    ].join('\r\n');
    expect(parseExtractedNotes(reply)).toEqual([
      '2023-05-19: The user ordered a green tea.',
      '2023-05-20: The user bought 3 model kits.',
      '**2023-05-21: The user lives in Lisbon.**',
    ]);
    expect(parseExtractedNotes('NONE')).toEqual([]);
    expect(parseExtractedNotes('')).toEqual([]);
    expect(parseExtractedNotes('-')).toEqual([]);
  });

  it('gives every note a unique task-scoped id and stores it as a host-asserted exemplar', () => {
    const task = longMemEvalTasks(JSON.parse(FIXTURE_TEXT) as unknown)[0]!;
    expect(extractNoteId('p-00', 1, 2)).toBe('p-00#x0001.0002');
    const items = extractNoteItems(task, 1, ['2023-05-10: a fact.', '2023-05-11: another fact.']);
    expect(items).toHaveLength(2);
    expect(items[0]?.id).toBe('p-00#x0001.0000');
    expect(items[1]?.id).toBe('p-00#x0001.0001');
    expect(items[0]?.statement).toBe('2023-05-10: a fact.');
    expect(items[0]?.tier).toBe('host-asserted');
  });
});

describe('target derivation and validation', () => {
  it('derives the 22 coverage misses of the committed R502 ledger in ledger order', () => {
    const targets = deriveExtractTargets(JSON.parse(ledgerText) as unknown, sha(ledgerText));
    expect(targets.schema).toBe(LME_EXTRACT_FIXTURE_SCHEMA);
    expect(targets.ids).toHaveLength(22);
    expect(targets.ids[0]).toBe('gpt4_59c863d7');
    expect(targets.source.ledgerSha256).toBe(sha(ledgerText));
    expect(Object.values(targets.classes).filter((value) => value === 'truncated')).toHaveLength(10);
    expect(Object.values(targets.classes).filter((value) => value === 'numeric')).toHaveLength(10);
    expect(Object.values(targets.classes).filter((value) => value === 'unretGold')).toHaveLength(2);
    expect(checkExtractTargets(JSON.parse(JSON.stringify(targets)) as unknown)).toEqual(targets);
  });

  it('refuses a ledger that is not the registered shape', () => {
    expect(() => deriveExtractTargets(null, 'x')).toThrow('must carry a rows array');
    expect(() => deriveExtractTargets({}, 'x')).toThrow('must carry a rows array');
    expect(() => deriveExtractTargets({ rows: [1] }, 'x')).toThrow('must carry an id and a treatment object');
    expect(() => deriveExtractTargets({ rows: [{ id: 1, treatment: {} }] }, 'x')).toThrow(
      'must carry an id and a treatment object',
    );
    expect(() => deriveExtractTargets({ rows: [{ id: 'a', treatment: 2 }] }, 'x')).toThrow(
      'must carry an id and a treatment object',
    );
    expect(() => deriveExtractTargets({ rows: [] }, 'x')).toThrow('must mark 22 coverage misses, got 0');
    const correctRow = { id: 'a', treatment: { correct: true, taskClass: 'truncated' } };
    const fullRow = { id: 'b', treatment: { correct: false, taskClass: 'full' } };
    expect(() => deriveExtractTargets({ rows: [correctRow, fullRow] }, 'x')).toThrow(
      'must mark 22 coverage misses, got 0',
    );
  });

  it('refuses a damaged targets fixture and names the field', () => {
    const good = JSON.parse(JSON.stringify(targetsOf())) as Record<string, unknown>;
    expect(() => checkExtractTargets(null)).toThrow('targets must be an object');
    expect(() => checkExtractTargets({ ...good, schema: 'x' })).toThrow(
      `targets schema must be ${LME_EXTRACT_FIXTURE_SCHEMA}`,
    );
    expect(() => checkExtractTargets({ ...good, source: null })).toThrow(
      'source must name ledger, ledgerSha256 and record',
    );
    expect(() => checkExtractTargets({ ...good, source: { ledger: 1, ledgerSha256: 'x', record: 'x' } })).toThrow(
      'source must name ledger, ledgerSha256 and record',
    );
    expect(() => checkExtractTargets({ ...good, source: { ledger: 'x', ledgerSha256: 1, record: 'x' } })).toThrow(
      'source must name ledger, ledgerSha256 and record',
    );
    expect(() => checkExtractTargets({ ...good, source: { ledger: 'x', ledgerSha256: 'x', record: 1 } })).toThrow(
      'source must name ledger, ledgerSha256 and record',
    );
    expect(() => checkExtractTargets({ ...good, ids: 'x' })).toThrow('ids must be a string array');
    expect(() => checkExtractTargets({ ...good, ids: [...IDS.slice(0, 21), 7] })).toThrow(
      'ids must be a string array',
    );
    expect(() => checkExtractTargets({ ...good, ids: IDS.slice(0, 21) })).toThrow(
      `targets must number ${LME_EXTRACT_TARGET_COUNT} ids`,
    );
    expect(() => checkExtractTargets({ ...good, ids: [...IDS.slice(0, 21), IDS[0]] })).toThrow('ids repeat');
    expect(() => checkExtractTargets({ ...good, classes: null })).toThrow('classes must be an object');
    expect(() =>
      checkExtractTargets({
        ...good,
        classes: { ...(good['classes'] as Record<string, string>), 'p-00': 'full' },
      }),
    ).toThrow('p-00 carries no coverage class');
    expect(() =>
      checkExtractTargets({
        ...good,
        classes: { ...(good['classes'] as Record<string, string>), extra: 'truncated' },
      }),
    ).toThrow('classes name a task outside the id list');
  });
});

describe('extract pilot record', () => {
  it('builds the record from stored replies with recomputed notes, packs and costs', async () => {
    const record = await buildExtractPilotRecord(specOf(), TARGETS, FIXTURE_TEXT, rawItems(8), 'completed');
    expect(record.schema).toBe(LME_EXTRACT_SCHEMA);
    expect(record.metric).toBe(LME_EXTRACT_METRIC);
    expect(record.arm).toBe(LME_EXTRACT_ARM);
    expect(record.baseline).toEqual({ arm: LME_EXTRACT_BASELINE_ARM, correct: 0, total: 22 });
    expect(record.planned).toBe(22);
    expect(record.dispatched).toBe(22);
    expect(record.stop).toBe('completed');
    expect(record.items[0]?.sessions).toBe(2);
    expect(record.items[0]?.extraction).toHaveLength(2);
    expect(record.items[0]?.notes).toBe(2);
    expect(record.items[1]?.notes).toBe(1);
    expect(record.items[0]?.pack.rendered).toContain('The user has 3 model kits.');
    expect(record.items[0]?.pack.ids[0]).toContain('p-00#x');
    expect(record.items[0]?.answer.promptSha256).toHaveLength(64);
    expect(record.items[0]?.judge?.promptSha256).toHaveLength(64);
    expect(record.totals.sessions).toBe(23);
    expect(record.totals.extractionCalls).toBe(23);
    expect(record.totals.emptyExtractions).toBe(0);
    expect(record.totals.notes).toBe(23);
    expect(record.totals.calls).toBe(23 + 22 + 22);
    expect(record.totals.parsed).toBe(22);
    expect(record.totals.parseFailures).toBe(0);
    expect(record.totals.judged).toBe(22);
    expect(record.totals.recovered).toBe(8);
    expect(record.totals.recoveredByClass).toEqual({ truncated: 8, numeric: 0, unretGold: 0, unretOther: 0 });
    expect(record.totals.promptTokens).toBe(67 * 1000);
    expect(record.totals.cachedTokens).toBe(67 * 100);
    expect(record.totals.completionTokens).toBe(67 * 200);
    expect(record.totals.cny).toBeCloseTo(record.totals.usd * 7.2, 3);
    // three off-peak turns summed per band: cached 0.9 + uncached 405 + out 360 micro-USD, rounded to 4 places
    expect(record.items[1]?.usd).toBe(0.0008);
    expect(record.verdicts).toEqual({
      ceilingRespected: true,
      planComplete: true,
      judgeComplete: true,
      promptsHashed: true,
      targetsMatched: true,
      parseGuard: true,
    });
    expect(record.verdict).toEqual({ outcome: 'proceed', recovered: 8, gate: LME_EXTRACT_RECOVERY_GATE, projectedDeltaPp: 1.6 });
    expect(record.limitations).toEqual(LME_EXTRACT_LIMITATIONS);
  });

  it('bills peak and off-peak turns in their own bands', async () => {
    const raw = rawItems(0);
    const withPeak: RawExtractItem[] = raw.map((item, index) =>
      index === 0
        ? {
            ...item,
            extraction: item.extraction.map((entry) => ({ ...entry, band: 'peak' as const })),
          }
        : item,
    );
    const record = await buildExtractPilotRecord(specOf(), TARGETS, FIXTURE_TEXT, withPeak, 'completed');
    // two extraction turns at peak bill 0.0010206 USD (rounded 0.001) and the two off-peak turns 0.0005.
    expect(record.items[0]?.usd).toBe(0.0015);
  });

  it('retires under the recovery gate and reports the projection', async () => {
    const record = await buildExtractPilotRecord(specOf(), TARGETS, FIXTURE_TEXT, rawItems(7), 'completed');
    expect(record.verdict.outcome).toBe('retire');
    expect(record.verdict.projectedDeltaPp).toBe(1.4);
    expect(record.totals.recoveredByClass).toEqual({ truncated: 7, numeric: 0, unretGold: 0, unretOther: 0 });
  });

  it('raises the parse guard when more than one answer is unparseable', async () => {
    const record = await buildExtractPilotRecord(
      specOf(),
      TARGETS,
      FIXTURE_TEXT,
      rawItems(0, LME_EXTRACT_PARSE_FAILURE_LIMIT + 1),
      'completed',
    );
    expect(record.totals.parseFailures).toBe(2);
    expect(record.totals.judged).toBe(20);
    expect(record.verdicts.parseGuard).toBe(false);
    expect(record.verdicts.judgeComplete).toBe(true);
    expect(record.verdict.outcome).toBe('parse_guard');
  });

  it('calls a run incomplete when the plan is short, the judge is missing or the ceiling is exceeded', async () => {
    const missingJudge = rawItems(8).map((item, index) =>
      index === 1 ? { ...item, judge: undefined } : item,
    );
    const first = await buildExtractPilotRecord(specOf(), TARGETS, FIXTURE_TEXT, missingJudge, 'completed');
    expect(first.verdicts.judgeComplete).toBe(false);
    expect(first.verdict.outcome).toBe('incomplete');
    expect(extractPilotLines(first).join('\n')).toContain('judgeComplete=false');
    const short = await buildExtractPilotRecord(specOf(), TARGETS, FIXTURE_TEXT, rawItems(8).slice(0, 5), 'call-ceiling');
    expect(short.verdicts.planComplete).toBe(false);
    expect(short.verdicts.targetsMatched).toBe(false);
    expect(short.verdict.outcome).toBe('incomplete');
    const empty = await buildExtractPilotRecord(specOf(), TARGETS, FIXTURE_TEXT, [], 'cost-ceiling');
    expect(empty.totals.tasks).toBe(0);
    expect(empty.verdicts.promptsHashed).toBe(false);
    expect(empty.verdicts.ceilingRespected).toBe(true);
    expect(empty.verdict.outcome).toBe('incomplete');
    const over = await buildExtractPilotRecord(specOf({ calls: 10, cny: 0.000001 }), TARGETS, FIXTURE_TEXT, rawItems(8), 'completed');
    expect(over.verdicts.ceilingRespected).toBe(false);
  });

  it('refuses malformed raw items and any target or session mismatch', async () => {
    await expect(
      buildExtractPilotRecord(specOf(), { ...TARGETS, ids: [...IDS.slice(0, 21), 'missing'], classes: { ...TARGETS.classes, missing: 'numeric' } }, FIXTURE_TEXT, [], 'completed'),
    ).rejects.toThrow('target missing is not in the fixture');
    await expect(
      buildExtractPilotRecord(specOf(), TARGETS, FIXTURE_TEXT, [null as unknown as RawExtractItem], 'completed'),
    ).rejects.toThrow('item must be an object');
    await expect(
      buildExtractPilotRecord(specOf(), TARGETS, FIXTURE_TEXT, [{ ...rawItems(0)[0]!, id: '' }], 'completed'),
    ).rejects.toThrow('item must carry an id');
    await expect(
      buildExtractPilotRecord(
        specOf(),
        TARGETS,
        FIXTURE_TEXT,
        [{ ...rawItems(0)[0]!, extraction: 'x' as unknown as DispatchTurnInput[] }],
        'completed',
      ),
    ).rejects.toThrow('extraction must be a turn array');
    await expect(
      buildExtractPilotRecord(
        specOf(),
        TARGETS,
        FIXTURE_TEXT,
        [{ ...rawItems(0)[0]!, extraction: [{ ...turn('x'), band: 'noon' as unknown as 'peak' }] }],
        'completed',
      ),
    ).rejects.toThrow('extraction must be a turn array');
    await expect(
      buildExtractPilotRecord(
        specOf(),
        TARGETS,
        FIXTURE_TEXT,
        [{ ...rawItems(0)[0]!, extraction: [{ ...turn('x'), calls: 0 }] }],
        'completed',
      ),
    ).rejects.toThrow('extraction must be a turn array');
    await expect(
      buildExtractPilotRecord(
        specOf(),
        TARGETS,
        FIXTURE_TEXT,
        [{ ...rawItems(0)[0]!, extraction: [{ ...turn('x'), reply: 4 as unknown as string }] }],
        'completed',
      ),
    ).rejects.toThrow('extraction must be a turn array');
    await expect(
      buildExtractPilotRecord(
        specOf(),
        TARGETS,
        FIXTURE_TEXT,
        [{ ...rawItems(0)[0]!, extraction: [{ ...turn('x'), usage: { promptTokens: 1.5, cachedTokens: 0, completionTokens: 0 } }] }],
        'completed',
      ),
    ).rejects.toThrow('extraction must be a turn array');
    await expect(
      buildExtractPilotRecord(
        specOf(),
        TARGETS,
        FIXTURE_TEXT,
        [{ ...rawItems(0)[0]!, extraction: [{ ...turn('x'), usage: null as unknown as DispatchTurnInput['usage'] }] }],
        'completed',
      ),
    ).rejects.toThrow('extraction must be a turn array');
    await expect(
      buildExtractPilotRecord(
        specOf(),
        TARGETS,
        FIXTURE_TEXT,
        [{ ...rawItems(0)[0]!, answer: null as unknown as DispatchTurnInput }],
        'completed',
      ),
    ).rejects.toThrow('answer must be a turn');
    await expect(
      buildExtractPilotRecord(
        specOf(),
        TARGETS,
        FIXTURE_TEXT,
        [{ ...rawItems(0)[0]!, judge: 'yes' as unknown as DispatchTurnInput }],
        'completed',
      ),
    ).rejects.toThrow('judge must be a turn when present');
    await expect(
      buildExtractPilotRecord(
        specOf(),
        TARGETS,
        FIXTURE_TEXT,
        [rawItem('not-a-target', ['2023-05-10: x'], '3', 'Yes')],
        'completed',
      ),
    ).rejects.toThrow('item not-a-target is not a target');
    const first = rawItems(0)[0]!;
    await expect(
      buildExtractPilotRecord(specOf(), TARGETS, FIXTURE_TEXT, [first, first], 'completed'),
    ).rejects.toThrow('item p-00 repeats');
    await expect(
      buildExtractPilotRecord(
        specOf(),
        TARGETS,
        FIXTURE_TEXT,
        [{ ...first, extraction: [first.extraction[0]!] }],
        'completed',
      ),
    ).rejects.toThrow('1 extraction replies for 2 sessions');
    await expect(
      buildExtractPilotRecord(
        specOf(),
        TARGETS,
        FIXTURE_TEXT,
        [rawItem('p-00', ['2023-05-10: x', '2023-05-10: y'], '', 'Yes')],
        'completed',
      ),
    ).rejects.toThrow('a judge turn was recorded for an unparseable answer');
  });

  it('replays a record from its replies and refuses every tampered field', async () => {
    const record = await buildExtractPilotRecord(specOf(), TARGETS, FIXTURE_TEXT, rawItems(8), 'completed');
    const rebuilt = await replayExtractPilot(record, TARGETS, FIXTURE_TEXT);
    expect(JSON.stringify(rebuilt)).toBe(JSON.stringify(record));

    const tamper = (edit: (copy: ExtractPilotRecord) => unknown): ExtractPilotRecord => {
      const copy = JSON.parse(JSON.stringify(record)) as ExtractPilotRecord;
      edit(copy);
      return copy;
    };
    const notesTampered = tamper((copy) => {
      (copy.items[0]!.extraction[0]! as { reply: string }).reply = '2023-05-10: A different fact.';
    });
    expect(JSON.stringify(await replayExtractPilot(notesTampered, TARGETS, FIXTURE_TEXT))).not.toBe(
      JSON.stringify(record),
    );
    const packTampered = tamper((copy) => {
      (copy.items[0]!.pack as { rendered: string }).rendered = '- tampered';
    });
    expect(JSON.stringify(await replayExtractPilot(packTampered, TARGETS, FIXTURE_TEXT))).not.toBe(
      JSON.stringify(packTampered),
    );
    const drifted = { ...record, schema: 'x' };
    await expect(replayExtractPilot(drifted, TARGETS, FIXTURE_TEXT)).rejects.toThrow('schema mismatch');
    const metric = { ...record, metric: 'x' as typeof record.metric };
    await expect(replayExtractPilot(metric, TARGETS, FIXTURE_TEXT)).rejects.toThrow('metric mismatch');
    const count = { ...record, targets: { ...record.targets, ids: 21 } };
    await expect(replayExtractPilot(count, TARGETS, FIXTURE_TEXT)).rejects.toThrow('names 21 targets, the fixture 22');
    const ledger = { ...record, targets: { ...record.targets, ledgerSha256: 'c'.repeat(64) } };
    await expect(replayExtractPilot(ledger, TARGETS, FIXTURE_TEXT)).rejects.toThrow('targets a different ledger');
    await expect(
      replayExtractPilot(record, TARGETS, JSON.stringify([{ question_id: 'other' }])),
    ).rejects.toThrow('fixture does not match the record sha256');
  });

  it('replays an answer-only item whose judge call was refused', async () => {
    const raw = rawItems(8).map((item, index) => (index === 1 ? { ...item, judge: undefined } : item));
    const record = await buildExtractPilotRecord(specOf(), TARGETS, FIXTURE_TEXT, raw, 'call-ceiling');
    expect(record.items[1]?.judge).toBeUndefined();
    const rebuilt = await replayExtractPilot(record, TARGETS, FIXTURE_TEXT);
    expect(JSON.stringify(rebuilt)).toBe(JSON.stringify(record));
  });

  it('prints one readback line per derived figure', async () => {
    const record = await buildExtractPilotRecord(specOf(), TARGETS, FIXTURE_TEXT, rawItems(8), 'completed');
    const lines = extractPilotLines(record);
    expect(lines).toHaveLength(10);
    expect(lines[0]).toContain('arm=cortex-notes-extract-session-stem-time-budget48k-pilot');
    expect(lines[3]).toContain('ids=22');
    expect(lines[5]).toContain('sessions=23');
    expect(lines[6]).toContain('recovered=8');
    expect(lines[8]).toContain('planComplete=true');
    expect(lines[9]).toContain('verdict outcome=proceed');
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
  it('extracts each session, answers from the notes and judges, then replays byte for byte', async () => {
    await withProvider(
      (prompt) => {
        if (prompt.startsWith('You keep a fact index')) {
          return successBody('2023-05-10: The user has 3 model kits.');
        }
        if (prompt.startsWith('I will give you')) return successBody('Yes');
        return successBody('3');
      },
      async (url, prompts) => {
        const record = await runExtractPilot({
          targets: TARGETS,
          fixtureText: FIXTURE_TEXT,
          client: clientAt(url),
          now: () => OFF_PEAK,
          model: 'deepseek-flash',
          ceiling: { calls: 200, cny: 10 },
          targetsSha256: 'b'.repeat(64),
        });
        expect(prompts.filter((prompt) => prompt.startsWith('You keep a fact index'))).toHaveLength(23);
        expect(prompts).toHaveLength(23 + 22 + 22);
        expect(record.stop).toBe('completed');
        expect(record.dispatched).toBe(22);
        expect(record.totals.recovered).toBe(22);
        expect(record.verdict.outcome).toBe('proceed');
        expect(record.items[0]?.pack.rendered).toContain('The user has 3 model kits.');
        expect(record.totals.cny).toBeCloseTo(record.totals.usd * 7.2, 3);
        const rebuilt = await replayExtractPilot(record, TARGETS, FIXTURE_TEXT);
        expect(JSON.stringify(rebuilt)).toBe(JSON.stringify(record));
        // The judge prompt the loopback saw is the one the record hashes.
        const judgePrompt = prompts.find((prompt) => prompt.startsWith('I will give you'))!;
        expect(record.items[0]?.judge?.promptSha256).toBe(sha(judgePrompt));
      },
    );
  });

  it('stops at the call ceiling before the judge call and keeps the answer-only item', async () => {
    await withProvider(
      (prompt) => {
        if (prompt.startsWith('You keep a fact index')) return successBody('2023-05-10: The user has 3 model kits.');
        if (prompt.startsWith('I will give you')) return successBody('Yes');
        return successBody('3');
      },
      async (url) => {
        const record = await runExtractPilot({
          targets: TARGETS,
          fixtureText: FIXTURE_TEXT,
          client: clientAt(url),
          now: () => OFF_PEAK,
          model: 'deepseek-flash',
          ceiling: { calls: 3, cny: 10 },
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

  it('stops at a refused answer call without recording a half-answered task', async () => {
    await withProvider(
      (prompt) => {
        if (prompt.startsWith('You keep a fact index')) return successBody('2023-05-10: The user has 3 model kits.');
        return successBody('3');
      },
      async (url) => {
        const record = await runExtractPilot({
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

  it('stops before the first call when the CNY ceiling refuses its worst case', async () => {
    await withProvider(
      () => successBody('unused'),
      async (url, prompts) => {
        const record = await runExtractPilot({
          targets: TARGETS,
          fixtureText: FIXTURE_TEXT,
          client: clientAt(url),
          now: () => OFF_PEAK,
          model: 'deepseek-flash',
          ceiling: { calls: 200, cny: 0.000001 },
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
        if (prompt.startsWith('You keep a fact index')) return successBody('2023-05-10: The user has 3 model kits.');
        if (prompt.startsWith('I will give you')) return successBody('Yes');
        return successBody('');
      },
      async (url, prompts) => {
        const record = await runExtractPilot({
          targets: TARGETS,
          fixtureText: FIXTURE_TEXT,
          client: clientAt(url, { maxCalls: 4 }),
          now: () => OFF_PEAK,
          model: 'deepseek-flash',
          ceiling: { calls: 200, cny: 10 },
          targetsSha256: 'b'.repeat(64),
        });
        // p-00 has two sessions: extraction, extraction, answer (empty, no judge), p-01 extraction, then the
        // client's own allowance refuses the next call.
        expect(prompts).toHaveLength(4);
        expect(record.stop).toBe('call-ceiling');
        expect(record.dispatched).toBe(1);
        expect(record.items[0]?.parsed).toBe(false);
        expect(record.items[0]?.judge).toBeUndefined();
      },
    );
  });

  it('refuses a target that the fixture does not carry', async () => {
    const short = JSON.stringify(
      IDS.slice(0, 21).map((id) => lmeRow(id, [['I have worked on 1 model kit.']])),
    );
    await withProvider(
      () => successBody('NONE'),
      async (url) => {
        await expect(
          runExtractPilot({
            targets: TARGETS,
            fixtureText: short,
            client: clientAt(url),
            now: () => OFF_PEAK,
            model: 'deepseek-flash',
            ceiling: { calls: 200, cny: 10 },
            targetsSha256: 'b'.repeat(64),
          }),
        ).rejects.toThrow(`extract pilot target ${IDS[21]!} is not in the fixture`);
      },
    );
  });
});
