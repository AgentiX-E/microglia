import { execFile } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * The read-gate command: `--derive` reproduces the committed 22-row fixture from the committed
 * R520 probe artefacts and the R521 read-loss fixture without a call; `--write` and `--check` agree
 * byte for byte; missing, bad and tampered fixtures and records are refused.
 */

const BIN = 'packages/microglia/src/eval/bin/longmemeval-read-gate-relaxation.ts';
const FIXTURE = 'eval/fixtures/longmemeval-read-gate-relaxation-r522.json';
const RECORD = 'poc-longmemeval-read-gate-relaxation-r522';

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
        const status =
          typeof (error as { code?: unknown }).code === 'number' ? (error as { code: number }).code : -1;
        resolve({ code: status, out: `${stdout ?? ''}${stderr ?? ''}` });
      },
    );
  });
}

describe('the read-gate command', () => {
  it('derives the committed fixture byte for byte without a call', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'mg-r522-derive-'));
    const target = join(dir, 'read-gate.json');
    const result = await run(['--derive'], { POC_READ_GATE_FIXTURE: target });
    expect(result.code).toBe(0);
    expect(result.out).toContain('22 rows');
    expect(readFileSync(target, 'utf8')).toBe(readFileSync(FIXTURE, 'utf8'));
  });

  it('writes and checks the committed record byte for byte', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'mg-r522-record-'));
    const written = await run(['--write', '--record', RECORD], { POC_RESULT_DIR: dir });
    expect(written.code).toBe(0);
    expect(written.out).toContain('outcome write-bound');
    expect(written.out).toContain('in session 9 -> in notes 4 -> in pack(all notes) 4');
    expect(readFileSync(join(dir, `${RECORD}.json`), 'utf8')).toBe(
      readFileSync(`eval/results/${RECORD}.json`, 'utf8'),
    );
    const checked = await run(['--check', '--record', RECORD], { POC_RESULT_DIR: dir });
    expect(checked.code).toBe(0);
    expect(checked.out).toContain('policy P0-gate: 49 candidates -> 49 hits -> 49 rendered, 7 empty packs');
    expect(checked.out).toContain('byte-for-byte replay: ok');
  });

  it('prints the record lines when asked to write without a record name', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'mg-r522-default-'));
    const result = await run(['--write'], { POC_RESULT_DIR: dir });
    expect(result.code).toBe(0);
    expect(result.out).toContain('metric: longmemeval-read-gate-relaxation@four-policies@zero-call/1');
  });

  it('refuses a missing fixture, a bad fixture, a missing record and a tampered record', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'mg-r522-bad-'));
    const missing = await run(['--check'], { POC_READ_GATE_FIXTURE: join(dir, 'nope.json') });
    expect(missing.code).toBe(1);
    expect(missing.out).toContain('cannot read read-gate fixture');

    const bad = join(dir, 'bad.json');
    writeFileSync(bad, JSON.stringify({ schema: 'bad/1' }), 'utf8');
    const wrongSchema = await run(['--check'], { POC_READ_GATE_FIXTURE: bad });
    expect(wrongSchema.code).toBe(1);
    expect(wrongSchema.out).toContain('read-gate fixture schema must be');

    const notJson = join(dir, 'not-json.json');
    writeFileSync(notJson, '{', 'utf8');
    const parseRun = await run(['--check'], { POC_READ_GATE_FIXTURE: notJson });
    expect(parseRun.code).toBe(1);
    expect(parseRun.out).toContain('read-gate fixture is not JSON');

    const noRecord = await run(['--check', '--record', RECORD], { POC_RESULT_DIR: dir });
    expect(noRecord.code).toBe(1);
    expect(noRecord.out).toContain('cannot read record');

    const tampered = readFileSync(`eval/results/${RECORD}.json`, 'utf8').replace(
      '"answerInSession": 9',
      '"answerInSession": 10',
    );
    writeFileSync(join(dir, `${RECORD}.json`), tampered, 'utf8');
    const drift = await run(['--check', '--record', RECORD], { POC_RESULT_DIR: dir });
    expect(drift.code).toBe(1);
    expect(drift.out).toContain('read-gate record drifted');
  });
});
