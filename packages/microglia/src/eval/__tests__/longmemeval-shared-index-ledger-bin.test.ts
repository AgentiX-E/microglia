import { createHash } from 'node:crypto';
import { execFile } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { LME_EXTRACT_SCHEMA, buildSessionExtractPrompt } from '../longmemeval-extract-pilot.js';
import { LME_SHARED_FIXTURE_SCHEMA, LME_SHARED_LEDGER_SCHEMA } from '../longmemeval-shared-index-ledger.js';

/**
 * The shared-index command, run as a command: the committed R519 ledger replays byte for byte,
 * `--write` rebuilds the same bytes, `--derive` censuses a released-format fixture end to end,
 * and a missing, tampered or foreign record, a bad fixture or a derive without a fixture is
 * refused with a named error.
 */

const BIN = 'packages/microglia/src/eval/bin/longmemeval-shared-index-ledger.ts';
const RECORD = 'poc-longmemeval-shared-index-ledger-r519';

function run(args: readonly string[], env: Record<string, string>): Promise<{ code: number; out: string }> {
  return new Promise((resolve) => {
    execFile(
      'npx',
      ['tsx', BIN, ...args],
      {
        encoding: 'utf8',
        env: { ...process.env, ...env },
        maxBuffer: 16 * 1024 * 1024,
        timeout: 120_000,
      },
      (error, stdout, stderr) => {
        if (error === null) {
          resolve({ code: 0, out: stdout });
          return;
        }
        const status = typeof (error as { code?: unknown }).code === 'number' ? (error as { code: number }).code : -1;
        resolve({ code: status, out: `${stdout ?? ''}${stderr ?? ''}` });
      },
    );
  });
}

const sha = (text: string): string => createHash('sha256').update(text, 'utf8').digest('hex');
const promptSha = (statement: string): string => sha(buildSessionExtractPrompt(statement));

describe('the shared-index command', () => {
  it('replays the committed R519 ledger and prints census, bills, coverage and verdict', async () => {
    const result = await run(['--check', '--record', RECORD], {});
    expect(result.code).toBe(0);
    expect(result.out).toContain('byte-for-byte replay: ok');
    expect(result.out).toContain('census: 500 tasks, 23854 sessions');
    expect(result.out).toContain('bill shared: 19540 calls');
    expect(result.out).toContain('verdict: outcome retire, dispatch false');
    expect(result.out).toContain('dispatch false');
  });

  it('rebuilds the committed record byte for byte from the committed fixture', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'mg-r519-write-'));
    const result = await run(['--write', '--record', RECORD], { POC_SHARED_RESULT_DIR: dir });
    expect(result.code).toBe(0);
    expect(readFileSync(join(dir, `${RECORD}.json`), 'utf8')).toBe(
      readFileSync(`eval/results/${RECORD}.json`, 'utf8'),
    );
  });

  it('derives a fixture from a released-format fixture, record and ledger end to end', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'mg-r519-derive-'));
    const dateA = '2023/05/20 (Sat) 10:00';
    const dateB = '2023/05/22 (Mon) 09:00';
    const dateC = '2023/05/23 (Tue) 08:00';
    const fullDoc = [
      {
        question_id: 'q1',
        question_type: 'single-session-user',
        question: 'What did the user say?',
        answer: 'hello one',
        question_date: '2023/06/01 (Thu) 00:00',
        answer_session_ids: ['s1'],
        haystack_dates: [dateA, dateB],
        haystack_session_ids: ['s1', 's2'],
        haystack_sessions: [[{ role: 'user', content: 'hello one' }], [{ role: 'user', content: 'hello two' }]],
      },
      {
        question_id: 'q2',
        question_type: 'single-session-user',
        question: 'What else did the user say?',
        answer: 'hello three',
        question_date: '2023/06/01 (Thu) 00:00',
        answer_session_ids: ['s3'],
        haystack_dates: [dateC],
        haystack_session_ids: ['s3'],
        haystack_sessions: [[{ role: 'user', content: 'hello three' }]],
      },
    ];
    const stmt = (date: string, session: string, text: string): string =>
      `[${date}] (${session}) user: ${text}`;
    const record = {
      schema: LME_EXTRACT_SCHEMA,
      totals: { sessions: 3 },
      items: [
        {
          id: 'q1',
          coverageClass: 'numeric',
          correct: true,
          pack: { rendered: '- fact' },
          extraction: [
            { promptSha256: promptSha(stmt(dateA, 's1', 'hello one')), usage: { promptTokens: 50, completionTokens: 5, cachedTokens: 0 } },
            { promptSha256: promptSha(stmt(dateB, 's2', 'hello two')), usage: { promptTokens: 60, completionTokens: 6, cachedTokens: 0 } },
          ],
        },
        {
          id: 'q2',
          coverageClass: 'truncated',
          correct: false,
          pack: { rendered: '' },
          extraction: [
            { promptSha256: promptSha(stmt(dateC, 's3', 'hello three')), usage: { promptTokens: 40, completionTokens: 4, cachedTokens: 0 } },
          ],
        },
      ],
    };
    const ledger = {
      schema: LME_SHARED_LEDGER_SCHEMA,
      rows: [
        { id: 'q1', baseline: { chars: 100 } },
        { id: 'q2', baseline: { chars: 200 } },
      ],
    };
    const fullPath = join(dir, 'full.json');
    const recordPath = join(dir, 'record.json');
    const ledgerPath = join(dir, 'ledger.json');
    const fixturePath = join(dir, 'fixture.json');
    writeFileSync(fullPath, JSON.stringify(fullDoc), 'utf8');
    writeFileSync(recordPath, JSON.stringify(record), 'utf8');
    writeFileSync(ledgerPath, JSON.stringify(ledger), 'utf8');
    const result = await run(['--derive', '--full', fullPath], {
      POC_SHARED_RECORD: recordPath,
      POC_SHARED_LEDGER: ledgerPath,
      POC_SHARED_FIXTURE: fixturePath,
    });
    expect(result.code).toBe(0);
    expect(result.out).toContain('2 rows, 3 calls, 2 coverage rows, release sha256 fbad039f');
    const fixture = JSON.parse(readFileSync(fixturePath, 'utf8')) as {
      schema: string;
      pilot: { tasks: number; sessions: number; promptsMatched: number };
      rows: { id: string; sessions: number }[];
      calls: { chars: number }[];
      coverage: { id: string; taskClass: string; recovered: boolean }[];
    };
    expect(fixture.schema).toBe(LME_SHARED_FIXTURE_SCHEMA);
    expect(fixture.pilot).toEqual({ tasks: 2, sessions: 3, promptsMatched: 3 });
    expect(fixture.rows.map((row) => row.id)).toEqual(['q1', 'q2']);
    expect(fixture.calls).toHaveLength(3);
    expect(fixture.coverage.map((row) => row.taskClass)).toEqual(['numeric', 'truncated']);
    expect(fixture.coverage.map((row) => row.recovered)).toEqual([true, false]);
  });

  it('refuses a derive without a released fixture or with an unreadable one', async () => {
    const bare = await run(['--derive'], { POC_LONGMEMEVAL_FULL: '' });
    expect(bare.code).toBe(1);
    expect(bare.out).toContain('--derive needs the released fixture');

    const dir = mkdtempSync(join(tmpdir(), 'mg-r519-derive-missing-'));
    const noFile = await run(['--derive', '--full', join(dir, 'nope.json')], {});
    expect(noFile.code).toBe(1);
    expect(noFile.out).toContain('cannot read released LongMemEval-S fixture');

    const badJson = join(dir, 'bad.json');
    writeFileSync(badJson, '{', 'utf8');
    const notJson = await run(['--derive', '--full', badJson], {});
    expect(notJson.code).toBe(1);
    expect(notJson.out).toContain('released LongMemEval-S fixture is not JSON');

    const fullOk = join(dir, 'full.json');
    writeFileSync(fullOk, JSON.stringify([]), 'utf8');
    const noRecord = await run(['--derive', '--full', fullOk], { POC_SHARED_RECORD: join(dir, 'missing.json') });
    expect(noRecord.code).toBe(1);
    expect(noRecord.out).toContain('cannot read R506 extraction record');

    const recordPath = join(dir, 'record.json');
    writeFileSync(recordPath, JSON.stringify({ schema: 'other/1' }), 'utf8');
    const foreignRecord = await run(['--derive', '--full', fullOk], { POC_SHARED_RECORD: recordPath });
    expect(foreignRecord.code).toBe(1);
    expect(foreignRecord.out).toContain('extract record is not a microglia.longmemeval-extract-pilot/1 record');
  });

  it('refuses a missing, tampered or foreign record and a missing, bad or unparsable fixture', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'mg-r519-bad-'));
    const missing = await run(['--check'], { POC_SHARED_RESULT_DIR: dir });
    expect(missing.code).toBe(1);
    expect(missing.out).toContain('cannot read record');

    const record = JSON.parse(readFileSync(`eval/results/${RECORD}.json`, 'utf8')) as Record<string, unknown>;
    const verdict = record['verdict'] as Record<string, unknown>;
    writeFileSync(
      join(dir, `${RECORD}.json`),
      JSON.stringify({ ...record, verdict: { ...verdict, outcome: 'proceed' } }),
      'utf8',
    );
    const drifted = await run(['--check'], { POC_SHARED_RESULT_DIR: dir });
    expect(drifted.code).toBe(1);
    expect(drifted.out).toContain('drifted from inputs');

    writeFileSync(join(dir, `${RECORD}.json`), JSON.stringify({ schema: 'other/1' }), 'utf8');
    const foreign = await run(['--check'], { POC_SHARED_RESULT_DIR: dir });
    expect(foreign.code).toBe(1);
    expect(foreign.out).toContain('is not a microglia.longmemeval-shared-index-ledger/1 record');

    const absent = await run(['--write'], {
      POC_SHARED_RESULT_DIR: dir,
      POC_SHARED_FIXTURE: join(dir, 'nope.json'),
    });
    expect(absent.code).toBe(1);
    expect(absent.out).toContain('cannot read ledger fixture');

    const badFixture = join(dir, 'bad.json');
    writeFileSync(badFixture, JSON.stringify({ schema: 'other/1' }), 'utf8');
    const badRun = await run(['--write'], { POC_SHARED_RESULT_DIR: dir, POC_SHARED_FIXTURE: badFixture });
    expect(badRun.code).toBe(1);
    expect(badRun.out).toContain('fixture schema must be');

    const notJson = join(dir, 'not-json.json');
    writeFileSync(notJson, '{', 'utf8');
    const parseRun = await run(['--check'], { POC_SHARED_RESULT_DIR: dir, POC_SHARED_FIXTURE: notJson });
    expect(parseRun.code).toBe(1);
    expect(parseRun.out).toContain('ledger fixture is not JSON');
  });
});
