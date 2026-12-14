/**
 * The state helpers, which are two functions and one constant but decide which cycle a promotion reads.
 *
 * `latestCycle` is by `seq` rather than by timestamp because a cycle's `at` is the caller's clock and two
 * cycles can share one. The test inserts an older cycle *after* a newer one, which is the ordering a
 * `Record` preserves and the one a timestamp comparison would get right by accident and a `seq`
 * comparison has to be written to get right.
 */
import { describe, expect, it } from 'vitest';
import { EMPTY_STATE, latestCycle, type CycleReport, type ControlState } from '../state.js';

const report = (cycleId: string, seq: number, at: number): CycleReport => ({
  cycleId,
  suiteRevision: 's1',
  baselineRunId: 'a',
  candidateRunId: 'b',
  delta: 0,
  ci95: [0, 0],
  costUsd: 0,
  contaminationRate: 0,
  verdict: 'PASS',
  rollbackReady: false,
  blockers: [],
  cases: 1,
  policy: { draws: 10, maxContamination: 0.05 },
  seq,
  at,
});

describe('the latest cycle', () => {
  it('is absent when nothing has been assessed', () => {
    expect(latestCycle(EMPTY_STATE)).toBeUndefined();
  });

  it('is the one with the highest sequence, not the latest clock', () => {
    const state: ControlState = {
      ...EMPTY_STATE,
      cycles: { newer: report('newer', 9, 100), older: report('older', 4, 900) },
    };
    expect(latestCycle(state)?.cycleId).toBe('newer');
  });

  it('keeps the first cycle when a later one carries a smaller sequence', () => {
    const state: ControlState = {
      ...EMPTY_STATE,
      cycles: { first: report('first', 7, 1), second: report('second', 2, 2) },
    };
    expect(latestCycle(state)?.cycleId).toBe('first');
  });
});
