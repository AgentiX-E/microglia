/**
 * Binding tests for the R388 paired first-fit validation.
 *
 * The R387 renderer fix was measured zero-call on packs; the R388 dispatch re-ran the first 45
 * LongMemEval-S tasks on the same arm as the R384 full record with the fixed renderer, so each task
 * pairs against its own old prompt and answer. These tests pin the paired reading to both committed
 * records so the documentation cannot drift from the artefact.
 */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

type Item = {
  readonly id: string;
  readonly promptSha256: string;
  readonly pack: { readonly rendered: string; readonly ids: readonly string[] };
  readonly correct: boolean;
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
  readonly ceiling: { readonly calls: number; readonly cny: number; readonly embeddingCny: number };
  readonly totals: {
    readonly correct: number;
    readonly accuracy: number;
    readonly calls: number;
    readonly cny: number;
  };
  readonly embedding: { readonly calls: number; readonly inputs: number; readonly tokens: number; readonly cny: number };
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

const OLD = read('poc-memory-lane-full-lme-r384.json');
const NEW = read('poc-memory-lane-firstfit-r388.json');
const OLD_BY_ID = new Map(OLD.items.map((item) => [item.id, item]));

const PAIRS = NEW.items.map((item) => {
  const before = OLD_BY_ID.get(item.id);
  if (before === undefined) throw new RangeError(`R388 item ${item.id} is not in the R384 record`);
  return {
    id: item.id,
    before,
    after: item,
    oldEmpty: before.pack.rendered.trim().length === 0,
    newEmpty: item.pack.rendered.trim().length === 0,
    changed: before.promptSha256 !== item.promptSha256,
  };
});

describe('the R388 paired first-fit validation', () => {
  it('is a complete bounded run on the same arm as the R384 full split', () => {
    expect(NEW.schema).toBe('microglia.memory-lane-dispatch/1');
    expect(NEW.lane).toBe('longmemeval-s');
    expect(NEW.arm).toBe(OLD.arm);
    expect(NEW.arm).toBe('cortex-notes-session-stem-time-hybrid');
    expect(NEW.model).toBe(OLD.model);
    expect(NEW.planned).toBe(45);
    expect(NEW.dispatched).toBe(45);
    expect(NEW.skipped).toBe(0);
    expect(NEW.stop).toBe('completed');
    expect(NEW.verdicts).toEqual({
      ceilingRespected: true,
      planComplete: true,
      judgeComplete: true,
      promptsHashed: true,
    });
    expect(NEW.ceiling).toEqual({ calls: 100, cny: 0.45, cnyPerUsd: 7.2, embeddingCny: 4.1 });
    expect(NEW.items).toHaveLength(45);
    expect(NEW.items.map((item) => item.id)).toEqual(OLD.items.slice(0, 45).map((item) => item.id));
  });

  it('pairs each task with its own R384 prompt and answer', () => {
    expect(PAIRS).toHaveLength(45);
    const oldEmpty = PAIRS.filter((pair) => pair.oldEmpty);
    const recovered = PAIRS.filter((pair) => pair.oldEmpty && !pair.newEmpty);
    const changed = PAIRS.filter((pair) => pair.changed);
    expect(oldEmpty).toHaveLength(12);
    expect(recovered).toHaveLength(11);
    expect(changed).toHaveLength(11);
    expect(PAIRS.filter((pair) => !pair.oldEmpty && pair.changed)).toHaveLength(0);
    expect(PAIRS.filter((pair) => pair.newEmpty).map((pair) => pair.id)).toEqual(['10d9b85a']);
    for (const pair of changed) {
      expect(pair.after.pack.ids).toHaveLength(1);
      expect(pair.after.pack.rendered.length).toBeGreaterThan(0);
      expect(pair.before.pack.ids).toHaveLength(0);
    }
    const unchanged = PAIRS.filter((pair) => !pair.changed);
    expect(unchanged).toHaveLength(34);
    expect(unchanged.every((pair) => pair.before.promptSha256 === pair.after.promptSha256)).toBe(true);
    expect(unchanged.filter((pair) => pair.before.correct !== pair.after.correct)).toHaveLength(0);
  });

  it('reports the paired accuracy change as one gained task and no lost task', () => {
    const oldCorrect = PAIRS.filter((pair) => pair.before.correct).length;
    const newCorrect = PAIRS.filter((pair) => pair.after.correct).length;
    expect(oldCorrect).toBe(14);
    expect(newCorrect).toBe(15);
    expect(NEW.totals.correct).toBe(15);
    expect(NEW.totals.accuracy).toBe(0.3333);
    expect(PAIRS.filter((pair) => !pair.before.correct && pair.after.correct).map((pair) => pair.id)).toEqual([
      '06db6396',
    ]);
    expect(PAIRS.filter((pair) => pair.before.correct && !pair.after.correct)).toEqual([]);
    const changed = PAIRS.filter((pair) => pair.changed);
    expect(changed.filter((pair) => pair.before.correct)).toHaveLength(1);
    expect(changed.filter((pair) => pair.after.correct)).toHaveLength(2);
  });

  it('pins the recorded spend and the peak-band caveat', () => {
    expect(NEW.totals.calls).toBe(90);
    expect(NEW.totals.cny).toBe(0.2131);
    expect(NEW.embedding.calls).toBe(196);
    expect(NEW.embedding.inputs).toBe(8629);
    expect(NEW.embedding.tokens).toBe(5863009);
    expect(NEW.embedding.cny).toBe(2.9315);
    const first45OldCny = PAIRS.reduce((sum, pair) => sum + pair.before.cny, 0);
    expect(Math.round(first45OldCny * 10000) / 10000).toBe(0.0744);
  });
});
