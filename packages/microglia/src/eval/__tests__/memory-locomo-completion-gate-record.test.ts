import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  COMPLETION_LOCOMO_CONFIG,
  checkMemoryCompletionLocomoGate,
  memoryCompletionLocomoLines,
  type CompletionLocomoInput,
  type MemoryCompletionLocomoRecord,
} from '../memory-locomo-completion-gate.js';

const FIXTURE_PATH = resolve(__dirname, '../../../../../eval/fixtures/memory-locomo-completion-gate.json');
const RECORD_PATH = resolve(__dirname, '../../../../../eval/results/poc-memory-locomo-completion-gate-r400.json');
const WINDOW_PATH = resolve(
  __dirname,
  '../../../../../eval/results/poc-memory-lane-full-locomo-window-r392.json',
);

function sha256(text: string): string {
  return createHash('sha256').update(text, 'utf8').digest('hex');
}

function fixtureInput(): { readonly text: string; readonly input: CompletionLocomoInput } {
  const text = readFileSync(FIXTURE_PATH, 'utf8');
  const parsed = JSON.parse(text) as Omit<CompletionLocomoInput, 'source'>;
  return {
    text,
    input: { ...parsed, source: { path: 'eval/fixtures/memory-locomo-completion-gate.json', sha256: sha256(text) } },
  };
}

describe('R400 LoCoMo completion record', () => {
  it('recomputes the committed record byte for byte from the fixture', () => {
    const { text, input } = fixtureInput();
    const recordText = readFileSync(RECORD_PATH, 'utf8');
    const record = JSON.parse(recordText) as MemoryCompletionLocomoRecord;
    checkMemoryCompletionLocomoGate(record, input, sha256(text));
    expect(JSON.stringify(record)).toBe(JSON.stringify(JSON.parse(recordText)));
    expect(sha256(text)).toBe('9102fb02d9129707950dce0a15aecf81e3c83ec873d401f080dd462cc13fb7c4');
    expect(sha256(recordText)).toBe('9ad34278510fd295899c0fc15b2c8534500ae0ec675c92a41a3dd8dcad51347b');
    expect(record.limitations).toHaveLength(4);
    expect(memoryCompletionLocomoLines(record)).toHaveLength(13);
    expect(input.rows).toHaveLength(1986);
  });

  it('reads coverage buckets, expansion costs and the completion headroom', () => {
    const record = JSON.parse(readFileSync(RECORD_PATH, 'utf8')) as MemoryCompletionLocomoRecord;
    expect(record.config).toEqual(COMPLETION_LOCOMO_CONFIG);
    expect(record.readings).toMatchObject({
      n: 1986,
      evidenceRefs: 2821,
      malformedRefs: 2,
      missingRefs: 525,
      itemsMissing: 298,
      completionHeadroomPp: 4.5102,
      coverage: {
        all: { n: 1684, correct: 964, accuracy: 0.5724 },
        partial: { n: 167, correct: 58, accuracy: 0.3473 },
        none: { n: 131, correct: 23, accuracy: 0.1756 },
        noEvidence: { n: 4, correct: 2, accuracy: 0.5 },
      },
      lexicalCeiling: { refs: 178, share: 0.339 },
      adjacentSession: {
        recovered: 196,
        recoverShare: 0.3733,
        itemsHelped: 131,
        addedChars: 50288089,
        meanAddedCharsPerItem: 25321,
      },
    });
    expect(record.readings.policies).toEqual([
      {
        name: 'neighbour1',
        limit: 1,
        recovered: 52,
        recoverShare: 0.099,
        itemsHelped: 52,
        newlyCompleted: 38,
        addedTurns: 22746,
        addedChars: 3227264,
        goldAdded: 52,
        precision: 0.0023,
        meanAddedCharsPerItem: 1625,
      },
      {
        name: 'neighbour2',
        limit: 2,
        recovered: 77,
        recoverShare: 0.1467,
        itemsHelped: 74,
        newlyCompleted: 51,
        addedTurns: 44938,
        addedChars: 6035195,
        goldAdded: 77,
        precision: 0.0017,
        meanAddedCharsPerItem: 3039,
      },
      {
        name: 'neighbour4',
        limit: 4,
        recovered: 91,
        recoverShare: 0.1733,
        itemsHelped: 85,
        newlyCompleted: 53,
        addedTurns: 61930,
        addedChars: 8126694,
        goldAdded: 91,
        precision: 0.0015,
        meanAddedCharsPerItem: 4092,
      },
    ]);
    const categories = new Map(record.readings.byCategory.map((entry) => [entry.category, entry]));
    expect(categories.get(1)).toEqual({
      category: 1,
      n: 282,
      evidenceRefs: 883,
      missingRefs: 323,
      itemsMissing: 161,
      correct: 120,
      accuracy: 0.4255,
    });
    expect(categories.get(4)).toMatchObject({ n: 841, missingRefs: 39, itemsMissing: 38, accuracy: 0.7705 });
    expect(Object.values(record.verdicts).every((value) => value === true)).toBe(true);
  });

  it('binds the fixture to the R392 LoCoMo window record and the official fixture', () => {
    const { text, input } = fixtureInput();
    const record = JSON.parse(readFileSync(RECORD_PATH, 'utf8')) as MemoryCompletionLocomoRecord;
    expect(record.source.sha256).toBe(sha256(text));
    expect(record.sources[0]?.recordSha256).toBe(sha256(readFileSync(WINDOW_PATH, 'utf8')));
    expect(record.sources[0]?.fixtureSha256).toBe(
      'aae63643df2ff7cdba0c020e06dcc2a0ff40b8d88246c8e738608433127c5cf7',
    );
    expect(input.sources[0]?.derivedBy).toBe('pnpm eval:memory-locomo-completion-gate -- --derive');
    expect(input.rows.filter((row) => row.missingRefs > 0)).toHaveLength(298);
    expect(input.rows.filter((row) => row.malformedRefs > 0)).toHaveLength(2);
    expect(input.rows.some((row) => row.newlyCompleted[2])).toBe(true);
  });
});
