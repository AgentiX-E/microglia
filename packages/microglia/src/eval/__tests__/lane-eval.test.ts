import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  LANE_EVAL_SCHEMA,
  REQUIRED_LANES,
  evaluateLanes,
  laneEvalLines,
  type LaneEvalReport,
} from '../lane-eval.js';
import type { PublicMatrixRecord } from '../public-matrix.js';

const RECORD = join(process.cwd(), 'eval', 'results', 'poc-public-matrix-r319.json');

function base(): Record<string, any> {
  return JSON.parse(readFileSync(RECORD, 'utf8')) as Record<string, any>;
}

describe('evaluateLanes', () => {
  it('audits the committed three-lane record into cards and paired intervals', () => {
    const report = evaluateLanes(base() as unknown as PublicMatrixRecord);
    expect(report.schema).toBe(LANE_EVAL_SCHEMA);
    expect(report.id).toBe('poc-public-matrix-r319');
    expect(report.lanes.map((lane) => lane.lane)).toEqual([...REQUIRED_LANES]);
    const [tau, bird, alf] = report.lanes;
    expect(tau).toMatchObject({ arms: 3, contrasts: 3, rows: 6, qcri: { rows: 6, complete: 6 } });
    expect(tau?.cards).toHaveLength(2);
    expect(tau?.intervals).toHaveLength(3);
    expect(bird).toMatchObject({ arms: 0, contrasts: 4, rows: 4, qcri: { rows: 4, complete: 4 } });
    expect(bird?.cards).toHaveLength(2);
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
      contrasts: 10,
      cards: 5,
      qcriRows: 13,
      qcriComplete: 13,
    });
    expect(report.cost).toEqual({ usd: 5.1891, cny: 37.3617, calls: 58967 });
  });

  it('renders the cards and paired intervals as deterministic lines', () => {
    const report = evaluateLanes(base() as unknown as PublicMatrixRecord);
    const lines = laneEvalLines(report);
    expect(lines[0]).toBe(
      '[eval] poc-public-matrix-r319 lanes=3 arms=3 contrasts=10 cards=5 qcri=13/13 ' +
        'cost=$5.1891 (CNY 37.3617) calls=58967',
    );
    expect(lines).toContain('[eval] lane tau2-retail arms=3 contrasts=3 cards=2 qcri=6/6');
    expect(lines).toContain('[eval] lane bird-dev arms=0 contrasts=4 cards=2 qcri=4/4');
    expect(
      lines.some((line) =>
        line.includes('paired bird-dev-full/full-vs-none none->full delta=-0.20pp [-1.83, 1.43] p=0.8763 mde=2.35pp UNRESOLVED noise=resolved-null'),
      ),
    ).toBe(true);
    expect(lines.some((line) => line.includes('sample=1534 model=deepseek-flash'))).toBe(true);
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

  it('projects every extra lane and all nine arms of the R381 matrix, required lanes first', () => {
    const record = JSON.parse(
      readFileSync(join(process.cwd(), 'eval', 'results', 'poc-public-matrix-r381.json'), 'utf8'),
    ) as PublicMatrixRecord;
    const report = evaluateLanes(record);
    expect(report.totals).toEqual({
      lanes: 9,
      arms: 9,
      contrasts: 11,
      cards: 12,
      qcriRows: 20,
      qcriComplete: 20,
    });
    expect(report.lanes.slice(0, 3).map((lane) => lane.lane)).toEqual([...REQUIRED_LANES]);
    expect(report.lanes.slice(3).map((lane) => lane.lane)).toEqual([
      'longmemeval-s',
      'locomo10',
      'judgebench',
      'rm-bench',
      'swe-bench-pro-v2',
      'tau2-interactive',
    ]);
    const judge = report.lanes.find((lane) => lane.lane === 'judgebench');
    expect(judge).toMatchObject({ arms: 1, contrasts: 0, rows: 1, qcri: { rows: 1, complete: 1 } });
    expect(judge?.intervals).toEqual([]);
    expect(judge?.cards).toHaveLength(1);
    expect(laneEvalLines(report)[0]).toBe(
      '[eval] poc-public-matrix-r381 lanes=9 arms=9 contrasts=11 cards=12 qcri=20/20 ' +
        'cost=$9.8271 (CNY 70.7555) calls=81719',
    );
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
