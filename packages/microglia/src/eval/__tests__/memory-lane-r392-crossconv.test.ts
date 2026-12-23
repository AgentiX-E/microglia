/**
 * Binding tests for the R392 cross-conversation LoCoMo paired record.
 *
 * R391's +9pp window-unit pairing lived entirely in `conv-26`. This record repeats the same two
 * lexical arms (turn concise as the old default, window concise as the promoted default) on a
 * deterministic stride of the remaining nine conversations, so the single-conversation boundary is
 * measured rather than assumed. Every number is pinned to the two committed records.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { mcnemarExact } from '../../protocol/index.js';

type Item = {
  readonly id: string;
  readonly correct: boolean;
  readonly parsed: boolean;
  readonly metric: number | null;
  readonly cny: number;
};

type Record = {
  readonly schema: string;
  readonly lane: string;
  readonly arm: string;
  readonly model: string;
  readonly judge: boolean;
  readonly offset?: number;
  readonly stride?: number;
  readonly planned: number;
  readonly dispatched: number;
  readonly skipped: number;
  readonly stop: string;
  readonly fixture: { readonly sha256: string; readonly tasks: number };
  readonly ceiling: { readonly calls: number; readonly cny: number; readonly cnyPerUsd: number };
  readonly totals: {
    readonly answered: number;
    readonly parseFailures: number;
    readonly correct: number;
    readonly accuracy: number;
    readonly deterministicCorrect: number;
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

const TURN = read('poc-memory-lane-locomo-crossconv-turn-r392.json');
const WINDOW = read('poc-memory-lane-locomo-crossconv-window-r392.json');
const R384 = read('poc-memory-lane-full-locomo-r384.json') as unknown as {
  readonly items: readonly { readonly id: string }[];
};

describe('the R392 cross-conversation LoCoMo paired validation', () => {
  it('is two complete bounded lexical runs over the same strided 100 tasks outside conv-26', () => {
    for (const record of [TURN, WINDOW]) {
      expect(record.schema).toBe('microglia.memory-lane-dispatch/1');
      expect(record.lane).toBe('locomo10');
      expect(record.model).toBe('deepseek-flash');
      expect(record.judge).toBe(false);
      expect(record.offset).toBe(199);
      expect(record.stride).toBe(18);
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
    expect(WINDOW.arm).toBe('cortex-notes-window-stem-concise-time');
    expect(TURN.arm).toBe('cortex-notes-stem-window-concise-time');
    const expected = Array.from({ length: 100 }, (_, index) => R384.items[199 + 18 * index]!.id);
    expect(TURN.items.map((item) => item.id)).toEqual(expected);
    expect(WINDOW.items.map((item) => item.id)).toEqual(expected);
    expect(new Set(expected.map((id) => id.split(':')[0])).size).toBe(9);
  });

  it('moves the paired accuracy from 0.57 to 0.61 with 10 gained tasks and six lost', () => {
    const turnById = new Map(TURN.items.map((item) => [item.id, item]));
    const pairs = WINDOW.items.map((after) => {
      const before = turnById.get(after.id);
      if (before === undefined) throw new RangeError(`item ${after.id} is not in the turn record`);
      return { before, after };
    });
    expect(TURN.totals.correct).toBe(57);
    expect(TURN.totals.accuracy).toBe(0.57);
    expect(WINDOW.totals.correct).toBe(61);
    expect(WINDOW.totals.accuracy).toBe(0.61);
    const gained = pairs.filter((pair) => !pair.before.correct && pair.after.correct);
    const lost = pairs.filter((pair) => pair.before.correct && !pair.after.correct);
    expect(gained).toHaveLength(10);
    expect(lost).toHaveLength(6);
    expect(pairs.filter((pair) => pair.before.correct && pair.after.correct)).toHaveLength(51);
    expect(pairs.filter((pair) => !pair.before.correct && !pair.after.correct)).toHaveLength(33);
    expect(mcnemarExact(10, 6)).toBeCloseTo(0.4545, 4);
  });

  it('pins the F1 means, parse failure and recorded LLM spend without embedding', () => {
    expect(TURN.totals.metricMean).toBe(0.532);
    expect(WINDOW.totals.metricMean).toBe(0.56);
    expect(TURN.totals.parseFailures).toBe(1);
    expect(TURN.totals.answered).toBe(99);
    expect(WINDOW.totals.answered).toBe(100);
    for (const record of [TURN, WINDOW]) {
      expect(record.totals.calls).toBe(100);
      expect(record.totals.completionTokens).toBeGreaterThan(0);
    }
    expect(TURN.totals.promptTokens).toBe(118778);
    expect(TURN.totals.cachedTokens).toBe(20480);
    expect(TURN.totals.completionTokens).toBe(33923);
    expect(TURN.totals.cny).toBe(0.2534);
    expect(WINDOW.totals.promptTokens).toBe(458032);
    expect(WINDOW.totals.cachedTokens).toBe(9088);
    expect(WINDOW.totals.completionTokens).toBe(31112);
    expect(WINDOW.totals.cny).toBe(0.6192);
    expect(WINDOW.totals.cny + TURN.totals.cny).toBeCloseTo(0.8726, 4);
  });
});
