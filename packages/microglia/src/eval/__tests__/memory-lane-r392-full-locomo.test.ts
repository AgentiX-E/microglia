/**
 * Binding tests for the R392 full-split LoCoMo default-arm record.
 *
 * R391 paired the lexical window concise arm on the first 100 tasks and promoted it as the LoCoMo
 * default, and R392 measured the same arm on all 1,986 tasks of the official split. This pins the
 * record to the manifest's `fullSplit['locomo10']` reading and to the earlier R384 hybrid record as
 * a non-paired contrast.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

type Item = {
  readonly id: string;
  readonly parsed: boolean;
  readonly pack?: { readonly ids: readonly string[]; readonly rendered: string };
};

type Record = {
  readonly schema: string;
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
    readonly tasks: number;
    readonly answered: number;
    readonly parseFailures: number;
    readonly correct: number;
    readonly accuracy: number;
    readonly deterministicCorrect: number;
    readonly judgeCorrect: number | null;
    readonly metricMean: number;
    readonly calls: number;
    readonly promptTokens: number;
    readonly cachedTokens: number;
    readonly completionTokens: number;
    readonly usd: number;
    readonly cny: number;
  };
  readonly verdicts: Record<string, boolean>;
  readonly items: readonly Item[];
  readonly embedding?: unknown;
};

function read(name: string): Record {
  return JSON.parse(readFileSync(join(process.cwd(), 'eval', 'results', name), 'utf8')) as Record;
}

const FULL = read('poc-memory-lane-full-locomo-window-r392.json');
const R384 = read('poc-memory-lane-full-locomo-r384.json');

describe('the R392 full-split LoCoMo window-default record', () => {
  it('is one complete bounded lexical dispatch over all 1,986 LoCoMo tasks', () => {
    expect(FULL.schema).toBe('microglia.memory-lane-dispatch/1');
    expect(FULL.lane).toBe('locomo10');
    expect(FULL.arm).toBe('cortex-notes-window-stem-concise-time');
    expect(FULL.model).toBe('deepseek-flash');
    expect(FULL.judge).toBe(false);
    expect(FULL.planned).toBe(1986);
    expect(FULL.dispatched).toBe(1986);
    expect(FULL.skipped).toBe(0);
    expect(FULL.stop).toBe('completed');
    expect(FULL.fixture).toEqual({
      sha256: 'aae63643df2ff7cdba0c020e06dcc2a0ff40b8d88246c8e738608433127c5cf7',
      tasks: 1986,
    });
    expect(FULL.ceiling).toEqual({ calls: 2300, cny: 25, cnyPerUsd: 7.2 });
    expect(FULL.verdicts).toEqual({
      ceilingRespected: true,
      planComplete: true,
      judgeComplete: true,
      promptsHashed: true,
    });
    expect(FULL.items).toHaveLength(1986);
    expect(FULL.items.map((item) => item.id)).toEqual(R384.items.map((item) => item.id));
    expect(FULL.embedding).toBeUndefined();
    expect(FULL.items.filter((item) => !item.parsed).map((item) => item.id)).toEqual([
      'conv-42:q219',
      'conv-42:q259',
      'conv-43:q38',
      'conv-44:q7',
      'conv-44:q43',
      'conv-44:q59',
      'conv-49:q177',
    ]);
  });

  it('pins the full-split accuracy at 0.5272 against the R384 hybrid 0.4773', () => {
    expect(FULL.totals.tasks).toBe(1986);
    expect(FULL.totals.answered).toBe(1979);
    expect(FULL.totals.parseFailures).toBe(7);
    expect(FULL.totals.correct).toBe(1047);
    expect(FULL.totals.accuracy).toBe(0.5272);
    expect(FULL.totals.deterministicCorrect).toBe(1047);
    expect(FULL.totals.judgeCorrect).toBeNull();
    expect(FULL.totals.metricMean).toBe(0.4971);
    expect(R384.totals.correct).toBe(948);
    expect(R384.totals.accuracy).toBe(0.4773);
    expect(R384.totals.metricMean).toBe(0.4517);
    expect(FULL.totals.correct - R384.totals.correct).toBe(99);
  });

  it('pins the full-split spend as LLM only, with no embedding bill', () => {
    expect(FULL.totals.calls).toBe(1987);
    expect(FULL.totals.promptTokens).toBe(9098840);
    expect(FULL.totals.cachedTokens).toBe(2196201);
    expect(FULL.totals.completionTokens).toBe(551796);
    expect(FULL.totals.usd).toBe(1.3731);
    expect(FULL.totals.cny).toBe(9.8863);
    expect(R384.embedding).toBeDefined();
  });

  it('pins the full-split pack composition of the default window arm', () => {
    const mean = (pick: (item: Item) => number): number =>
      FULL.items.reduce((sum, item) => sum + pick(item), 0) / FULL.items.length;
    expect(mean((item) => item.pack?.ids.length ?? 0)).toBeCloseTo(10.716, 3);
    expect(mean((item) => item.pack?.rendered.length ?? 0)).toBeCloseTo(15213.144, 3);
    expect(FULL.items.filter((item) => (item.pack?.rendered ?? '').trim() === '')).toHaveLength(0);
    for (const item of FULL.items) {
      expect(item.pack?.rendered.length ?? 16001).toBeLessThanOrEqual(16000);
    }
  });
});
