/**
 * Binding tests for the R391 paired LoCoMo write-unit validation and the full-split LongMemEval-S
 * window-arm record.
 *
 * R389 measured the 1,600-character window unit zero-call on both lanes; R390 validated it on the
 * first 100 LongMemEval-S tasks and made it the lane default. R391 buys the two remaining readings:
 * a paired LoCoMo dispatch (turn concise default against the window concise candidate on the same
 * first 100 tasks) and a full-split 500-task LongMemEval-S dispatch of the promoted default arm.
 * These tests pin every number and the spend to the committed records so documentation cannot drift.
 */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { mcnemarExact } from '../../protocol/index.js';

type Item = {
  readonly id: string;
  readonly promptSha256: string;
  readonly pack?: { readonly rendered: string; readonly ids: readonly string[] };
  readonly correct: boolean;
  readonly judgeCorrect: boolean | null;
  readonly deterministicCorrect: boolean;
  readonly parsed: boolean;
  readonly metric: number | null;
  readonly cny: number;
};

type Record = {
  readonly schema: string;
  readonly metric: string;
  readonly lane: string;
  readonly arm: string;
  readonly model: string;
  readonly judge: boolean;
  readonly planned: number;
  readonly dispatched: number;
  readonly skipped: number;
  readonly stop: string;
  readonly fixture: { readonly sha256: string; readonly tasks: number };
  readonly ceiling: { readonly calls: number; readonly cny: number; readonly cnyPerUsd: number };
  readonly totals: {
    readonly correct: number;
    readonly accuracy: number;
    readonly deterministicCorrect: number;
    readonly judgeCorrect: number | null;
    readonly metricMean: number | null;
    readonly calls: number;
    readonly promptTokens: number;
    readonly cachedTokens: number;
    readonly completionTokens: number;
    readonly cny: number;
  };
  readonly verdicts: {
    readonly ceilingRespected: boolean;
    readonly planComplete: boolean;
    readonly judgeComplete: boolean;
    readonly promptsHashed: boolean;
  };
  readonly items: readonly Item[];
};

function read(name: string): Record {
  return JSON.parse(readFileSync(join(process.cwd(), 'eval', 'results', name), 'utf8')) as Record;
}

const LOCOMO_TURN = read('poc-memory-lane-locomo-concise-r391.json');
const LOCOMO_WINDOW = read('poc-memory-lane-locomo-window-concise-r391.json');
const LME_FULL = read('poc-memory-lane-full-lme-window-r391.json');
const R384_LME = read('poc-memory-lane-full-lme-r384.json');
const R384_LOCOMO = read('poc-memory-lane-full-locomo-r384.json');

const TURN_BY_ID = new Map(LOCOMO_TURN.items.map((item) => [item.id, item]));
const PAIRS = LOCOMO_WINDOW.items.map((item) => {
  const before = TURN_BY_ID.get(item.id);
  if (before === undefined) throw new RangeError(`R391 item ${item.id} is not in the turn record`);
  return { id: item.id, before, after: item };
});

function mean(items: readonly Item[], pick: (item: Item) => number): number {
  return items.reduce((sum, item) => sum + pick(item), 0) / items.length;
}

describe('the R391 paired LoCoMo write-unit validation', () => {
  it('is two complete bounded lexical runs over the same first 100 LoCoMo tasks', () => {
    for (const record of [LOCOMO_TURN, LOCOMO_WINDOW]) {
      expect(record.schema).toBe('microglia.memory-lane-dispatch/1');
      expect(record.lane).toBe('locomo10');
      expect(record.model).toBe('deepseek-flash');
      expect(record.judge).toBe(false);
      expect(record.planned).toBe(100);
      expect(record.dispatched).toBe(100);
      expect(record.skipped).toBe(0);
      expect(record.stop).toBe('completed');
      expect(record.fixture).toEqual({
        sha256: 'aae63643df2ff7cdba0c020e06dcc2a0ff40b8d88246c8e738608433127c5cf7',
        tasks: 1986,
      });
      expect(record.ceiling).toEqual({ calls: 260, cny: 1.5, cnyPerUsd: 7.2 });
      expect(record.verdicts).toEqual({
        ceilingRespected: true,
        planComplete: true,
        judgeComplete: true,
        promptsHashed: true,
      });
      expect(record.items).toHaveLength(100);
      expect('embedding' in record).toBe(false);
    }
    expect(LOCOMO_TURN.arm).toBe('cortex-notes-stem-window-concise-time');
    expect(LOCOMO_WINDOW.arm).toBe('cortex-notes-window-stem-concise-time');
    expect(LOCOMO_WINDOW.arm).not.toBe(LOCOMO_TURN.arm);
    const canonical = R384_LOCOMO.items.slice(0, 100).map((item) => item.id);
    expect(LOCOMO_TURN.items.map((item) => item.id)).toEqual(canonical);
    expect(LOCOMO_WINDOW.items.map((item) => item.id)).toEqual(canonical);
    expect(canonical[0]).toBe('conv-26:q0');
    expect(canonical[99]).toBe('conv-26:q99');
  });

  it('moves the paired accuracy from 0.49 to 0.58 with 11 gained tasks and two lost', () => {
    expect(PAIRS).toHaveLength(100);
    const turnCorrect = PAIRS.filter((pair) => pair.before.correct).length;
    const windowCorrect = PAIRS.filter((pair) => pair.after.correct).length;
    expect(turnCorrect).toBe(49);
    expect(windowCorrect).toBe(58);
    expect(LOCOMO_TURN.totals.accuracy).toBe(0.49);
    expect(LOCOMO_WINDOW.totals.accuracy).toBe(0.58);
    const gained = PAIRS.filter((pair) => !pair.before.correct && pair.after.correct);
    const lost = PAIRS.filter((pair) => pair.before.correct && !pair.after.correct);
    expect(gained).toHaveLength(11);
    expect(gained.map((pair) => pair.id)).not.toContain('conv-26:q23');
    expect(lost.map((pair) => pair.id)).toEqual(['conv-26:q23', 'conv-26:q85']);
    expect(PAIRS.filter((pair) => pair.before.correct && pair.after.correct)).toHaveLength(47);
    expect(PAIRS.filter((pair) => !pair.before.correct && !pair.after.correct)).toHaveLength(40);
    expect(mcnemarExact(11, 2)).toBeCloseTo(0.0225, 4);
  });

  it('pins the token-F1 metric means and the recorded spend as LLM only', () => {
    expect(LOCOMO_TURN.totals.metricMean).toBe(0.4727);
    expect(LOCOMO_WINDOW.totals.metricMean).toBe(0.565);
    const metricGains = PAIRS.filter((pair) => (pair.after.metric ?? 0) > (pair.before.metric ?? 0)).length;
    const metricLosses = PAIRS.filter((pair) => (pair.after.metric ?? 0) < (pair.before.metric ?? 0)).length;
    expect(metricGains).toBe(23);
    expect(metricLosses).toBe(6);
    expect(LOCOMO_TURN.totals.calls).toBe(100);
    expect(LOCOMO_WINDOW.totals.calls).toBe(100);
    expect(LOCOMO_TURN.totals.cny).toBe(0.1987);
    expect(LOCOMO_WINDOW.totals.cny).toBe(0.5508);
    expect(Math.round((LOCOMO_TURN.totals.cny + LOCOMO_WINDOW.totals.cny) * 10000) / 10000).toBe(0.7495);
    expect(LOCOMO_TURN.totals.promptTokens).toBe(118941);
    expect(LOCOMO_TURN.totals.cachedTokens).toBe(25088);
    expect(LOCOMO_TURN.totals.completionTokens).toBe(22363);
    expect(LOCOMO_WINDOW.totals.promptTokens).toBe(445445);
    expect(LOCOMO_WINDOW.totals.cachedTokens).toBe(20096);
    expect(LOCOMO_WINDOW.totals.completionTokens).toBe(21036);
  });

  it('pins the pack composition difference the window unit produces on LoCoMo', () => {
    expect(mean(LOCOMO_TURN.items, (item) => item.pack?.ids.length ?? 0)).toBe(17.93);
    expect(mean(LOCOMO_WINDOW.items, (item) => item.pack?.ids.length ?? 0)).toBe(11.01);
    expect(mean(LOCOMO_TURN.items, (item) => item.pack?.rendered.length ?? 0)).toBeCloseTo(3818.04, 2);
    expect(mean(LOCOMO_WINDOW.items, (item) => item.pack?.rendered.length ?? 0)).toBeCloseTo(15216.29, 2);
    expect(LOCOMO_TURN.items.filter((item) => (item.pack?.rendered ?? '').trim() === '')).toHaveLength(0);
    expect(LOCOMO_WINDOW.items.filter((item) => (item.pack?.rendered ?? '').trim() === '')).toHaveLength(0);
    for (const item of LOCOMO_TURN.items) {
      expect(item.pack?.rendered.length ?? 4001).toBeLessThanOrEqual(4000);
    }
    for (const item of LOCOMO_WINDOW.items) {
      expect(item.pack?.rendered.length ?? 16001).toBeLessThanOrEqual(16000);
    }
  });
});

describe('the R391 full-split LongMemEval-S window-arm record', () => {
  it('is one complete bounded lexical dispatch over all 500 LongMemEval-S tasks', () => {
    expect(LME_FULL.schema).toBe('microglia.memory-lane-dispatch/1');
    expect(LME_FULL.lane).toBe('longmemeval-s');
    expect(LME_FULL.arm).toBe('cortex-notes-window-stem-time');
    expect(LME_FULL.model).toBe('deepseek-flash');
    expect(LME_FULL.judge).toBe(true);
    expect(LME_FULL.planned).toBe(500);
    expect(LME_FULL.dispatched).toBe(500);
    expect(LME_FULL.skipped).toBe(0);
    expect(LME_FULL.stop).toBe('completed');
    expect(LME_FULL.fixture).toEqual({
      sha256: 'fbad039f9f0d0a80e5661d4cf813ba75df67e4e910aee270d3fe50b955967211',
      tasks: 500,
    });
    expect(LME_FULL.ceiling).toEqual({ calls: 1300, cny: 5, cnyPerUsd: 7.2 });
    expect(LME_FULL.verdicts).toEqual({
      ceilingRespected: true,
      planComplete: true,
      judgeComplete: true,
      promptsHashed: true,
    });
    expect(LME_FULL.items.map((item) => item.id)).toEqual(R384_LME.items.map((item) => item.id));
    expect(LME_FULL.items).toHaveLength(500);
    expect('embedding' in LME_FULL).toBe(false);
    expect(LME_FULL.items.filter((item) => !item.parsed)).toHaveLength(1);
  });

  it('pins the full-split judge accuracy at 0.772 against the R384 hybrid session 0.34', () => {
    expect(LME_FULL.totals.correct).toBe(386);
    expect(LME_FULL.totals.accuracy).toBe(0.772);
    expect(LME_FULL.totals.judgeCorrect).toBe(386);
    expect(LME_FULL.totals.deterministicCorrect).toBe(294);
    expect(R384_LME.totals.accuracy).toBe(0.34);
    expect(R384_LME.totals.correct).toBe(170);
    expect(LME_FULL.totals.correct - R384_LME.totals.correct).toBe(216);
  });

  it('pins the full-split spend as LLM only, with no embedding bill', () => {
    expect(LME_FULL.totals.calls).toBe(999);
    expect(LME_FULL.totals.promptTokens).toBe(1855850);
    expect(LME_FULL.totals.cachedTokens).toBe(317309);
    expect(LME_FULL.totals.completionTokens).toBe(183003);
    expect(LME_FULL.totals.cny).toBe(2.4588);
    expect(R384_LME.embedding).toBeDefined();
  });

  it('pins the full-split pack composition of the window arm', () => {
    expect(mean(LME_FULL.items, (item) => item.pack?.ids.length ?? 0)).toBe(10.46);
    expect(mean(LME_FULL.items, (item) => item.pack?.rendered.length ?? 0)).toBeCloseTo(14814.278, 3);
    expect(LME_FULL.items.filter((item) => (item.pack?.rendered ?? '').trim() === '')).toHaveLength(0);
    for (const item of LME_FULL.items) {
      expect(item.pack?.rendered.length ?? 16001).toBeLessThanOrEqual(16000);
    }
  });
});
