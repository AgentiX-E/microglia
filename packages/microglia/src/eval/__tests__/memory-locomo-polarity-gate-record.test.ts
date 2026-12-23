import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  POLARITY_LOCOMO_CONFIG,
  checkMemoryPolarityLocomoGate,
  memoryPolarityLocomoLines,
  type MemoryPolarityLocomoRecord,
  type PolarityLocomoInput,
} from '../memory-locomo-polarity-gate.js';

const FIXTURE_PATH = resolve(__dirname, '../../../../../eval/fixtures/memory-locomo-polarity-gate.json');
const RECORD_PATH = resolve(__dirname, '../../../../../eval/results/poc-memory-locomo-polarity-gate-r398.json');
const WINDOW_PATH = resolve(
  __dirname,
  '../../../../../eval/results/poc-memory-lane-full-locomo-window-r392.json',
);

function sha256(text: string): string {
  return createHash('sha256').update(text, 'utf8').digest('hex');
}

function fixtureInput(): { readonly text: string; readonly input: PolarityLocomoInput } {
  const text = readFileSync(FIXTURE_PATH, 'utf8');
  const parsed = JSON.parse(text) as Omit<PolarityLocomoInput, 'source'>;
  return {
    text,
    input: { ...parsed, source: { path: 'eval/fixtures/memory-locomo-polarity-gate.json', sha256: sha256(text) } },
  };
}

describe('R398 LoCoMo polarity record', () => {
  it('recomputes the committed record byte for byte from the fixture', () => {
    const { text, input } = fixtureInput();
    const recordText = readFileSync(RECORD_PATH, 'utf8');
    const record = JSON.parse(recordText) as MemoryPolarityLocomoRecord;
    checkMemoryPolarityLocomoGate(record, input, sha256(text));
    expect(JSON.stringify(record)).toBe(JSON.stringify(JSON.parse(recordText)));
    expect(sha256(text)).toBe('711ac2791001ae7e7d34ec5a71d368961460df75e29d5e7985478a0533a0fe3a');
    expect(sha256(recordText)).toBe('1d488acc55758bbb1aab2775a95c79205925193b063f94360f7af9b81ab8ce69');
    expect(record.limitations).toHaveLength(4);
    expect(memoryPolarityLocomoLines(record)).toHaveLength(10);
    expect(input.rows).toHaveLength(1542);
  });

  it('reads the head-policy collapse and the frame-only no-op on the full LoCoMo split', () => {
    const record = JSON.parse(readFileSync(RECORD_PATH, 'utf8')) as MemoryPolarityLocomoRecord;
    expect(record.config).toEqual(POLARITY_LOCOMO_CONFIG);
    expect(record.readings).toMatchObject({
      n: 1542,
      lines: 16527,
      datedLines: 16527,
      framedHead: 1542,
      framedTail: 1542,
      goldInPack: 683,
      pastShare: 0.0136,
      baseline: { top1: 491, top3: 610, mrr: 0.3615, improved: 0, worsened: 0 },
      head: { top1: 103, top3: 257, mrr: 0.1732, improved: 52, worsened: 520 },
      tail: { top1: 491, top3: 610, mrr: 0.3615, improved: 0, worsened: 0 },
    });
    const categories = new Map(record.readings.byCategory.map((entry) => [entry.category, entry]));
    expect(categories.get(1)).toEqual({
      category: 1,
      n: 282,
      goldInPack: 52,
      top1Before: 14,
      top1Head: 8,
      top1Tail: 14,
      improvedHead: 15,
      worsenedHead: 26,
    });
    expect(categories.get(2)).toEqual({
      category: 2,
      n: 321,
      goldInPack: 126,
      top1Before: 86,
      top1Head: 22,
      top1Tail: 86,
      improvedHead: 10,
      worsenedHead: 94,
    });
    expect(categories.get(4)).toEqual({
      category: 4,
      n: 841,
      goldInPack: 496,
      top1Before: 388,
      top1Head: 70,
      top1Tail: 388,
      improvedHead: 25,
      worsenedHead: 398,
    });
    expect(Object.values(record.verdicts).every((value) => value === true)).toBe(true);
  });

  it('binds the fixture to the R392 LoCoMo window record and the official fixture', () => {
    const { text, input } = fixtureInput();
    const record = JSON.parse(readFileSync(RECORD_PATH, 'utf8')) as MemoryPolarityLocomoRecord;
    expect(record.source.sha256).toBe(sha256(text));
    expect(record.sources[0]?.recordSha256).toBe(sha256(readFileSync(WINDOW_PATH, 'utf8')));
    expect(record.sources[0]?.fixtureSha256).toBe(
      'aae63643df2ff7cdba0c020e06dcc2a0ff40b8d88246c8e738608433127c5cf7',
    );
    expect(input.sources[0]?.derivedBy).toBe('pnpm eval:memory-locomo-polarity-gate -- --derive');
    expect(input.rows.every((row) => row.framedHead && row.framedTail)).toBe(true);
    expect(input.rows.some((row) => row.polarity === 'past')).toBe(true);
    expect(input.rows.some((row) => row.rankBefore === 0)).toBe(true);
  });
});
