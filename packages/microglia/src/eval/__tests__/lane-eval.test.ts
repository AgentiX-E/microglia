import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  DEFAULT_EVAL_RECORD,
  LANE_EVAL_SCHEMA,
  MICROGLIA_CLI_USAGE,
  REQUIRED_LANES,
  evaluateLanes,
  laneEvalLines,
  runCli,
  type LaneEvalReport,
} from '../lane-eval.js';
import type { PublicMatrixRecord } from '../public-matrix.js';

const RECORD = join(process.cwd(), 'eval', 'results', 'poc-public-matrix-r317.json');

function base(): Record<string, any> {
  return JSON.parse(readFileSync(RECORD, 'utf8')) as Record<string, any>;
}

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

describe('evaluateLanes', () => {
  it('audits the committed three-lane record into cards and paired intervals', () => {
    const report = evaluateLanes(base() as unknown as PublicMatrixRecord);
    expect(report.schema).toBe(LANE_EVAL_SCHEMA);
    expect(report.id).toBe('poc-public-matrix-r317');
    expect(report.lanes.map((lane) => lane.lane)).toEqual([...REQUIRED_LANES]);
    const [tau, bird, alf] = report.lanes;
    expect(tau).toMatchObject({ arms: 3, contrasts: 3, rows: 6, qcri: { rows: 6, complete: 6 } });
    expect(tau?.cards).toHaveLength(2);
    expect(tau?.intervals).toHaveLength(3);
    expect(bird).toMatchObject({ arms: 0, contrasts: 3, rows: 3, qcri: { rows: 3, complete: 3 } });
    expect(bird?.cards).toHaveLength(1);
    expect(alf).toMatchObject({ arms: 0, contrasts: 3, rows: 3, qcri: { rows: 3, complete: 3 } });
    expect(alf?.cards[0]?.judge).toEqual({ kind: 'none' });
    expect(alf?.intervals[0]).toMatchObject({
      id: 'alfworld/kind+anyline-vs-none-anyline',
      deltaPp: 24.45,
      verdict: 'BENEFIT',
      noise: { state: 'significant' },
    });
    expect(report.totals).toEqual({
      lanes: 3,
      arms: 3,
      contrasts: 9,
      cards: 4,
      qcriRows: 12,
      qcriComplete: 12,
    });
    expect(report.cost).toEqual({ usd: 4.7288, cny: 34.0475, calls: 53794 });
  });

  it('renders the cards and paired intervals as deterministic lines', () => {
    const report = evaluateLanes(base() as unknown as PublicMatrixRecord);
    const lines = laneEvalLines(report);
    expect(lines[0]).toBe(
      '[eval] poc-public-matrix-r317 lanes=3 arms=3 contrasts=9 cards=4 qcri=12/12 ' +
        'cost=$4.7288 (CNY 34.0475) calls=53794',
    );
    expect(lines).toContain('[eval] lane tau2-retail arms=3 contrasts=3 cards=2 qcri=6/6');
    expect(lines.some((line) => line.includes('memory=none'))).toBe(true);
    expect(lines.some((line) => line.includes('memory=cortex:SqliteStorage:admit=0.5'))).toBe(true);
    expect(lines).toContain(
      '[eval]   paired alfworld/kind+anyline-vs-none-anyline none@anyline->always-in@kind+anyline ' +
        'delta=+24.45pp [18.98, 29.93] p=0.0000 mde=8.97pp BENEFIT noise=significant',
    );
    expect(lines.some((line) => line.includes('temp=default seed=7 trials=1 k=- memory=microglia sota rule store'))).toBe(
      true,
    );
    expect(
      lines.some((line) => line.includes('temp=0 seed=20261120 trials=1 k=- memory=microglia rule bank')),
    ).toBe(true);
  });

  it('renders a card with no seed, no temperature, no k and no memory layer', () => {
    const report = evaluateLanes(base() as unknown as PublicMatrixRecord);
    const first = report.lanes[0]?.cards[0];
    if (first === undefined) throw new Error('fixture has no card');
    const synthetic: LaneEvalReport = {
      ...report,
      lanes: [
        {
          lane: 'tau2-retail',
          arms: 1,
          contrasts: 1,
          rows: 2,
          cards: [{ ...first, memoryLayer: null, sampling: { temperature: null, seed: null, trials: 1, k: null } }],
          intervals: [],
          qcri: { rows: 2, complete: 2 },
        },
      ],
    };
    const lines = laneEvalLines(synthetic);
    expect(lines[2]).toContain('temp=default seed=none trials=1 k=- memory=none');
  });

  it('refuses a record that is not a matrix, lacks bills, or has an inconsistent census', () => {
    const refuses = (mutate: (record: Record<string, any>) => void, pattern: RegExp): void => {
      const record = base();
      mutate(record);
      expect(() => evaluateLanes(record as unknown as PublicMatrixRecord)).toThrow(pattern);
    };
    expect(() => evaluateLanes(null as never)).toThrow(/not a microglia\.public-matrix\/1 record/);
    expect(() => evaluateLanes([] as never)).toThrow(/not a microglia\.public-matrix\/1 record/);
    expect(() => evaluateLanes({ schema: 'other/1' } as never)).toThrow(
      /not a microglia\.public-matrix\/1 record/,
    );
    refuses((record) => {
      record['arms'] = 'none';
    }, /no arms and contrasts lists/);
    refuses((record) => {
      delete record['contrasts'];
    }, /no arms and contrasts lists/);
    refuses((record) => {
      delete record['sources'];
    }, /no source bills/);
    refuses((record) => {
      record['sources'] = [];
    }, /no source bills/);
    refuses((record) => {
      delete record['census'];
    }, /census does not match the matrix rows/);
    refuses((record) => {
      record['census']['rows'] = 99;
    }, /census does not match the matrix rows/);
    refuses((record) => {
      record['census']['qcri']['rows'] = 99;
    }, /census does not match the matrix rows/);
    refuses((record) => {
      record['census']['qcri']['complete'] = 11;
    }, /census does not match the matrix rows/);
    refuses((record) => {
      record['census']['cost']['usd'] = 1;
    }, /census cost disagrees with the source bills/);
    refuses((record) => {
      record['census']['cost']['cny'] = 1;
    }, /census cost disagrees with the source bills/);
    refuses((record) => {
      record['census']['cost']['calls'] = 1;
    }, /census cost disagrees with the source bills/);
  });

  it('refuses a tampered card, an incomplete QCRI row and a malformed row field', () => {
    const refuses = (mutate: (record: Record<string, any>) => void, pattern: RegExp): void => {
      const record = base();
      mutate(record);
      expect(() => evaluateLanes(record as unknown as PublicMatrixRecord)).toThrow(pattern);
    };
    refuses((record) => {
      record['arms'][0]['card']['harnessHash'] = '0000000000000000';
    }, /Harness Card hash does not recompute/);
    refuses((record) => {
      record['arms'][0]['rawTrajectoryRef'] = '';
    }, /QCRI 8\/9 \(rawTrajectoryRef/);
    refuses((record) => {
      record['contrasts'][0]['metric'] = '';
    }, /QCRI 8\/9 \(metric/);
    refuses((record) => {
      record['arms'][0]['accuracy'] = 1.5;
      record['arms'][0]['interval'] = { low: 0, high: 2 };
    }, /accuracy must be a fraction in \[0, 1\]/);
    refuses((record) => {
      record['arms'][0]['n'] = 0;
    }, /n must be a positive integer/);
    refuses((record) => {
      record['contrasts'][0]['p'] = 2;
    }, /p must be a probability in \[0, 1\]/);
    refuses((record) => {
      record['contrasts'][0]['mdePp'] = 0;
    }, /mdePp must be a positive finite number/);
    refuses((record) => {
      record['contrasts'][0]['verdict'] = 'MAYBE';
    }, /unknown verdict 'MAYBE'/);
    refuses((record) => {
      record['contrasts'][0]['noise']['state'] = 'loud';
    }, /unknown noise state 'loud'/);
  });

  it('refuses a record missing a required lane or a lane with no paired interval', () => {
    const missing = base();
    missing['contrasts'] = missing['contrasts'].filter((row: { lane: string }) => row.lane !== 'alfworld');
    let census = missing['census'];
    const rows = missing['arms'].length + missing['contrasts'].length;
    census['rows'] = rows;
    census['qcri'] = { rows, complete: rows, failed: 0 };
    expect(() => evaluateLanes(missing as unknown as PublicMatrixRecord)).toThrow(
      /missing required lane\(s\): alfworld/,
    );

    const noIntervals = base();
    noIntervals['contrasts'] = noIntervals['contrasts'].filter((row: { lane: string }) => row.lane !== 'tau2-retail');
    census = noIntervals['census'];
    const kept = noIntervals['arms'].length + noIntervals['contrasts'].length;
    census['rows'] = kept;
    census['qcri'] = { rows: kept, complete: kept, failed: 0 };
    expect(() => evaluateLanes(noIntervals as unknown as PublicMatrixRecord)).toThrow(
      /lane 'tau2-retail' has no paired interval/,
    );
  });
});

describe('microglia eval', () => {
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

  it('prints usage for a missing or unknown command and for --help', () => {
    const dir = mkdtempSync(join(tmpdir(), 'microglia-cli-'));
    const empty = harness(dir);
    expect(runCli([], empty.io)).toBe(1);
    expect(empty.err).toEqual([MICROGLIA_CLI_USAGE]);
    const wrong = harness(dir);
    expect(runCli(['build'], wrong.io)).toBe(1);
    expect(wrong.err).toEqual([MICROGLIA_CLI_USAGE]);
    const help = harness(dir);
    expect(runCli(['eval', '--help'], help.io)).toBe(0);
    expect(help.out).toEqual([MICROGLIA_CLI_USAGE]);
    const short = harness(dir);
    expect(runCli(['eval', '-h'], short.io)).toBe(0);
    expect(short.out).toEqual([MICROGLIA_CLI_USAGE]);
  });

  it('refuses unknown flags and a missing --record value', () => {
    const dir = mkdtempSync(join(tmpdir(), 'microglia-cli-'));
    const unknown = harness(dir);
    expect(runCli(['eval', '--wat'], unknown.io)).toBe(1);
    expect(unknown.err).toEqual([`microglia eval: unknown argument '--wat'`, MICROGLIA_CLI_USAGE]);
    const bare = harness(dir);
    expect(runCli(['eval', '--record'], bare.io)).toBe(1);
    expect(bare.err).toEqual(['microglia eval: --record needs a name']);
    const emptyName = harness(dir);
    expect(runCli(['eval', '--record', ''], emptyName.io)).toBe(1);
    expect(emptyName.err).toEqual(['microglia eval: --record needs a name']);
    const flagNext = harness(dir);
    expect(runCli(['eval', '--record', '--other'], flagNext.io)).toBe(1);
    expect(flagNext.err).toEqual(['microglia eval: --record needs a name']);
  });

  it('refuses a missing file, non-JSON text and a record that fails its audit', () => {
    const dir = mkdtempSync(join(tmpdir(), 'microglia-cli-'));
    const missing = harness(dir);
    expect(runCli(['eval', '--record', 'absent'], missing.io)).toBe(1);
    expect(missing.err).toEqual([`microglia eval: no record at ${join(dir, 'absent.json')}`]);

    writeFileSync(join(dir, 'broken.json'), '{not json');
    const broken = harness(dir);
    expect(runCli(['eval', '--record', 'broken'], broken.io)).toBe(1);
    expect(broken.err).toEqual([`microglia eval: '${join(dir, 'broken.json')}' is not JSON`]);

    writeFileSync(join(dir, 'wrong.json'), JSON.stringify({ schema: 'other/1' }));
    const wrong = harness(dir);
    expect(runCli(['eval', '--record', 'wrong'], wrong.io)).toBe(1);
    expect(wrong.err).toEqual(['microglia eval: not a microglia.public-matrix/1 record']);
  });

  it('prints the three-lane report for a valid record and defaults to the committed name', () => {
    const dir = mkdtempSync(join(tmpdir(), 'microglia-cli-'));
    const record = base();
    writeFileSync(join(dir, 'good.json'), JSON.stringify(record));
    const named = harness(dir);
    expect(runCli(['eval', '--record', 'good'], named.io)).toBe(0);
    expect(named.err).toEqual([]);
    expect(named.out[0]).toContain('[eval] poc-public-matrix-r317 lanes=3 arms=3 contrasts=9');

    expect(DEFAULT_EVAL_RECORD).toBe('poc-public-matrix-r317');
    writeFileSync(join(dir, `${DEFAULT_EVAL_RECORD}.json`), JSON.stringify(record));
    const defaulted = harness(dir);
    expect(runCli(['eval'], defaulted.io)).toBe(0);
    expect(defaulted.out).toHaveLength(named.out.length);
    expect(clone(defaulted.out)).toEqual(named.out);
  });
});
