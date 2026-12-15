import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  DEFAULT_BACKFLOW_RECORD,
  DEFAULT_EVAL_RECORD,
  MICROGLIA_CLI_USAGE,
  runCli,
} from '../command.js';

const MATRIX_RECORD = join(process.cwd(), 'eval', 'results', 'poc-public-matrix-r319.json');
const BACKFLOW_RECORD = join(process.cwd(), 'eval', 'results', 'poc-backflow-r318.json');

function matrix(): Record<string, any> {
  return JSON.parse(readFileSync(MATRIX_RECORD, 'utf8')) as Record<string, any>;
}

function backflow(): Record<string, any> {
  return JSON.parse(readFileSync(BACKFLOW_RECORD, 'utf8')) as Record<string, any>;
}

function harness(dir: string): {
  out: string[];
  err: string[];
  io: { out: (line: string) => void; err: (line: string) => void; resultDir: string };
} {
  const out: string[] = [];
  const err: string[] = [];
  return {
    out,
    err,
    io: { out: (line) => out.push(line), err: (line) => err.push(line), resultDir: dir },
  };
}

describe('microglia command', () => {
  it('prints usage for a missing or unknown command and for top-level help', () => {
    const dir = mkdtempSync(join(tmpdir(), 'microglia-cli-'));
    const empty = harness(dir);
    expect(runCli([], empty.io)).toBe(1);
    expect(empty.err).toEqual([MICROGLIA_CLI_USAGE]);
    const wrong = harness(dir);
    expect(runCli(['build'], wrong.io)).toBe(1);
    expect(wrong.err).toEqual([MICROGLIA_CLI_USAGE]);
    const help = harness(dir);
    expect(runCli(['--help'], help.io)).toBe(0);
    expect(help.out).toEqual([MICROGLIA_CLI_USAGE]);
    const short = harness(dir);
    expect(runCli(['-h'], short.io)).toBe(0);
    expect(short.out).toEqual([MICROGLIA_CLI_USAGE]);
    expect(MICROGLIA_CLI_USAGE).toBe('usage: microglia <eval|backflow> [--record <name>]');
  });

  it('prints usage for --help on either subcommand', () => {
    const dir = mkdtempSync(join(tmpdir(), 'microglia-cli-'));
    for (const command of ['eval', 'backflow']) {
      for (const flag of ['--help', '-h']) {
        const help = harness(dir);
        expect(runCli([command, flag], help.io), `${command} ${flag}`).toBe(0);
        expect(help.out).toEqual([MICROGLIA_CLI_USAGE]);
      }
    }
  });

  it('refuses unknown flags and a missing --record value under each subcommand prefix', () => {
    const dir = mkdtempSync(join(tmpdir(), 'microglia-cli-'));
    for (const command of ['eval', 'backflow']) {
      const unknown = harness(dir);
      expect(runCli([command, '--wat'], unknown.io)).toBe(1);
      expect(unknown.err).toEqual([`microglia ${command}: unknown argument '--wat'`, MICROGLIA_CLI_USAGE]);
      for (const tail of [['--record'], ['--record', ''], ['--record', '--other']]) {
        const bare = harness(dir);
        expect(runCli([command, ...tail], bare.io)).toBe(1);
        expect(bare.err).toEqual([`microglia ${command}: --record needs a name`]);
      }
    }
  });

  it('refuses a missing file and non-JSON text under each subcommand prefix', () => {
    const dir = mkdtempSync(join(tmpdir(), 'microglia-cli-'));
    writeFileSync(join(dir, 'broken.json'), '{not json');
    for (const command of ['eval', 'backflow']) {
      const missing = harness(dir);
      expect(runCli([command, '--record', 'absent'], missing.io)).toBe(1);
      expect(missing.err).toEqual([`microglia ${command}: no record at ${join(dir, 'absent.json')}`]);
      const broken = harness(dir);
      expect(runCli([command, '--record', 'broken'], broken.io)).toBe(1);
      expect(broken.err).toEqual([`microglia ${command}: '${join(dir, 'broken.json')}' is not JSON`]);
    }
  });

  it('audits and prints the three-lane report for a valid record and defaults to the committed name', () => {
    const dir = mkdtempSync(join(tmpdir(), 'microglia-cli-'));
    const record = matrix();
    writeFileSync(join(dir, 'good.json'), JSON.stringify(record));
    const named = harness(dir);
    expect(runCli(['eval', '--record', 'good'], named.io)).toBe(0);
    expect(named.err).toEqual([]);
    expect(named.out[0]).toContain('[eval] poc-public-matrix-r319 lanes=3 arms=3 contrasts=10');

    expect(DEFAULT_EVAL_RECORD).toBe('poc-public-matrix-r319');
    writeFileSync(join(dir, `${DEFAULT_EVAL_RECORD}.json`), JSON.stringify(record));
    const defaulted = harness(dir);
    expect(runCli(['eval'], defaulted.io)).toBe(0);
    expect(defaulted.out).toEqual(named.out);
  });

  it('refuses a matrix record that fails its audit', () => {
    const dir = mkdtempSync(join(tmpdir(), 'microglia-cli-'));
    writeFileSync(join(dir, 'wrong.json'), JSON.stringify({ schema: 'other/1' }));
    const wrong = harness(dir);
    expect(runCli(['eval', '--record', 'wrong'], wrong.io)).toBe(1);
    expect(wrong.err).toEqual(['microglia eval: not a microglia.public-matrix/1 record']);
  });

  it('adjudicates and prints a backflow record and defaults to the committed name', () => {
    const dir = mkdtempSync(join(tmpdir(), 'microglia-cli-'));
    const record = backflow();
    writeFileSync(join(dir, 'good.json'), JSON.stringify(record));
    const named = harness(dir);
    expect(runCli(['backflow', '--record', 'good'], named.io)).toBe(0);
    expect(named.err).toEqual([]);
    expect(named.out).toHaveLength(34);
    expect(named.out[0]).toBe(
      '[backflow] poc-backflow-r318 candidates=32 admitted=16 rejected=16 interception=0.5000 [0.3363, 0.6637]',
    );
    expect(named.out[1]).toBe(
      '[backflow]   reasons holdout-leak=4 eval-contamination=4 lineage-broken=2 oracle-failed=2 ' +
        'empty-patch-passes=2 duplicate=2',
    );
    expect(named.out[2]).toContain('[backflow]   admit bf-c01 digest=');
    expect(named.out.find((line) => line.includes('bf-p01'))).toContain('reject bf-p01 holdout-leak digest=');

    expect(DEFAULT_BACKFLOW_RECORD).toBe('poc-backflow-r318');
    writeFileSync(join(dir, `${DEFAULT_BACKFLOW_RECORD}.json`), JSON.stringify(record));
    const defaulted = harness(dir);
    expect(runCli(['backflow'], defaulted.io)).toBe(0);
    expect(defaulted.out).toEqual(named.out);
  });

  it('refuses a backflow record that fails its audit, including a tampered stored audit', () => {
    const dir = mkdtempSync(join(tmpdir(), 'microglia-cli-'));
    writeFileSync(join(dir, 'wrong.json'), JSON.stringify({ schema: 'other/1' }));
    const wrong = harness(dir);
    expect(runCli(['backflow', '--record', 'wrong'], wrong.io)).toBe(1);
    expect(wrong.err).toEqual(['microglia backflow: not a microglia.backflow/1 document']);

    const tampered = backflow();
    tampered['audit']['rows'][0]['verdict'] = 'reject';
    writeFileSync(join(dir, 'tampered.json'), JSON.stringify(tampered));
    const refused = harness(dir);
    expect(runCli(['backflow', '--record', 'tampered'], refused.io)).toBe(1);
    expect(refused.err).toEqual(['microglia backflow: backflow audit does not recompute']);
  });
});
