/**
 * Binding tests for the R390 paired write-unit validation.
 *
 * R389 measured the write unit zero-call on packs: at a fixed top-16, 16,000-character budget the
 * 1,600-character window unit represents every gold session on LongMemEval-S while the session unit
 * fits on 122 of 500. R390 bought the accuracy effect with two paired lexical dispatches over the
 * same first 100 LongMemEval-S tasks: one on the session arm and one on the window arm. These tests
 * pin the paired reading and its spend to both committed records so documentation cannot drift.
 */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

type Item = {
  readonly id: string;
  readonly promptSha256: string;
  readonly pack: { readonly rendered: string; readonly ids: readonly string[] };
  readonly correct: boolean;
  readonly judgeCorrect: boolean;
  readonly deterministicCorrect: boolean;
  readonly cny: number;
};

type Record = {
  readonly schema: string;
  readonly metric: string;
  readonly lane: string;
  readonly arm: string;
  readonly model: string;
  readonly planned: number;
  readonly dispatched: number;
  readonly skipped: number;
  readonly stop: string;
  readonly ceiling: { readonly calls: number; readonly cny: number; readonly cnyPerUsd: number };
  readonly totals: {
    readonly correct: number;
    readonly accuracy: number;
    readonly deterministicCorrect: number;
    readonly calls: number;
    readonly cny: number;
    readonly promptTokens: number;
    readonly completionTokens: number;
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

const SESSION = read('poc-memory-lane-window-session-r390.json');
const WINDOW = read('poc-memory-lane-window-unit-r390.json');
const R384 = read('poc-memory-lane-full-lme-r384.json');
const SESSION_BY_ID = new Map(SESSION.items.map((item) => [item.id, item]));

const PAIRS = WINDOW.items.map((item) => {
  const before = SESSION_BY_ID.get(item.id);
  if (before === undefined) throw new RangeError(`R390 item ${item.id} is not in the session record`);
  return { id: item.id, before, after: item };
});

describe('the R390 paired write-unit validation', () => {
  it('is two complete bounded lexical runs over the same first 100 LongMemEval-S tasks', () => {
    for (const record of [SESSION, WINDOW]) {
      expect(record.schema).toBe('microglia.memory-lane-dispatch/1');
      expect(record.lane).toBe('longmemeval-s');
      expect(record.model).toBe('deepseek-flash');
      expect(record.planned).toBe(100);
      expect(record.dispatched).toBe(100);
      expect(record.skipped).toBe(0);
      expect(record.stop).toBe('completed');
      expect(record.ceiling).toEqual({ calls: 260, cny: 1.5, cnyPerUsd: 7.2 });
      expect(record.verdicts).toEqual({
        ceilingRespected: true,
        planComplete: true,
        judgeComplete: true,
        promptsHashed: true,
      });
      expect(record.items).toHaveLength(100);
    }
    expect(SESSION.arm).toBe('cortex-notes-session-stem-time');
    expect(WINDOW.arm).toBe('cortex-notes-window-stem-time');
    expect(WINDOW.arm).not.toBe(SESSION.arm);
    const canonical = R384.items.slice(0, 100).map((item) => item.id);
    expect(SESSION.items.map((item) => item.id)).toEqual(canonical);
    expect(WINDOW.items.map((item) => item.id)).toEqual(canonical);
    expect('embedding' in SESSION).toBe(false);
    expect('embedding' in WINDOW).toBe(false);
  });

  it('moves the paired accuracy from 0.37 to 0.79 with 43 gained tasks and one lost', () => {
    expect(PAIRS).toHaveLength(100);
    const sessionCorrect = PAIRS.filter((pair) => pair.before.judgeCorrect).length;
    const windowCorrect = PAIRS.filter((pair) => pair.after.judgeCorrect).length;
    expect(sessionCorrect).toBe(37);
    expect(windowCorrect).toBe(79);
    expect(SESSION.totals.accuracy).toBe(0.37);
    expect(WINDOW.totals.accuracy).toBe(0.79);
    const gained = PAIRS.filter((pair) => !pair.before.judgeCorrect && pair.after.judgeCorrect);
    const lost = PAIRS.filter((pair) => pair.before.judgeCorrect && !pair.after.judgeCorrect);
    expect(gained).toHaveLength(43);
    expect(lost.map((pair) => pair.id)).toEqual(['07741c45']);
    const agreeCorrect = PAIRS.filter((pair) => pair.before.judgeCorrect && pair.after.judgeCorrect);
    expect(agreeCorrect).toHaveLength(36);
    expect(PAIRS.filter((pair) => !pair.before.judgeCorrect && !pair.after.judgeCorrect)).toHaveLength(20);
    expect(SESSION.totals.deterministicCorrect).toBe(27);
    expect(WINDOW.totals.deterministicCorrect).toBe(59);
  });

  it('pins the recorded spend as LLM only with no embedding calls', () => {
    expect(SESSION.totals.calls).toBe(200);
    expect(WINDOW.totals.calls).toBe(200);
    expect(SESSION.totals.cny).toBe(0.2167);
    expect(WINDOW.totals.cny).toBe(0.5479);
    expect(Math.round((SESSION.totals.cny + WINDOW.totals.cny) * 10000) / 10000).toBe(0.7646);
    expect(SESSION.totals.promptTokens).toBe(316412);
    expect(WINDOW.totals.promptTokens).toBe(368388);
    expect(SESSION.totals.completionTokens).toBe(24810);
    expect(WINDOW.totals.completionTokens).toBe(35048);
  });

  it('pins the pack composition difference the mechanism gate predicted', () => {
    const mean = (items: readonly Item[], pick: (item: Item) => number): number =>
      items.reduce((sum, item) => sum + pick(item), 0) / items.length;
    expect(mean(SESSION.items, (item) => item.pack.ids.length)).toBe(1.06);
    expect(mean(WINDOW.items, (item) => item.pack.ids.length)).toBe(10.37);
    expect(mean(SESSION.items, (item) => item.pack.rendered.length)).toBeCloseTo(12306.83, 1);
    expect(mean(WINDOW.items, (item) => item.pack.rendered.length)).toBeCloseTo(14810.19, 2);
    expect(SESSION.items.filter((item) => item.pack.rendered.trim() === '')).toHaveLength(2);
    expect(WINDOW.items.filter((item) => item.pack.rendered.trim() === '')).toHaveLength(0);
    for (const item of WINDOW.items) expect(item.pack.rendered.length).toBeLessThanOrEqual(16000);
  });
});
