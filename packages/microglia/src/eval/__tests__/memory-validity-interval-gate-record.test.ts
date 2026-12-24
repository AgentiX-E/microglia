import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  VALIDITY_INTERVAL_CONFIG,
  checkMemoryValidityIntervalGate,
  memoryValidityIntervalLines,
  type MemoryValidityIntervalRecord,
  type ValidityInput,
} from '../memory-validity-interval-gate.js';

const FIXTURE_PATH = resolve(__dirname, '../../../../../eval/fixtures/memory-validity-interval-gate.json');
const RECORD_PATH = resolve(__dirname, '../../../../../eval/results/poc-memory-validity-interval-r402.json');
const LME_RECORD_PATH = resolve(
  __dirname,
  '../../../../../eval/results/poc-memory-lane-full-lme-window-polarity-r395.json',
);
const LOCOMO_RECORD_PATH = resolve(
  __dirname,
  '../../../../../eval/results/poc-memory-lane-full-locomo-window-r392.json',
);

function sha256(text: string): string {
  return createHash('sha256').update(text, 'utf8').digest('hex');
}

function fixtureInput(): { readonly text: string; readonly input: ValidityInput } {
  const text = readFileSync(FIXTURE_PATH, 'utf8');
  const parsed = JSON.parse(text) as Omit<ValidityInput, 'source'>;
  return {
    text,
    input: {
      ...parsed,
      source: { path: 'eval/fixtures/memory-validity-interval-gate.json', sha256: sha256(text) },
    },
  };
}

describe('R402 validity interval record', () => {
  it('recomputes the committed record byte for byte from the fixture', () => {
    const { text, input } = fixtureInput();
    const recordText = readFileSync(RECORD_PATH, 'utf8');
    const record = JSON.parse(recordText) as MemoryValidityIntervalRecord;
    checkMemoryValidityIntervalGate(record, input, sha256(text));
    expect(JSON.stringify(record)).toBe(JSON.stringify(JSON.parse(recordText)));
    expect(sha256(text)).toBe('006ec24e1ce1b0bcb116f5a726cd7f60e34bc200c6fdf5aa2e6048a91883a209');
    expect(sha256(recordText)).toBe('782b9d04f15864ef55808c5b3926a9aed9ec9316e167376b73534ec2033f82f9');
    expect(record.limitations).toHaveLength(4);
    expect(memoryValidityIntervalLines(record)).toHaveLength(15);
    expect(input.rows).toHaveLength(2486);
  });

  it('reads the deletion losses on both lanes and knowledge-update strata', () => {
    const record = JSON.parse(readFileSync(RECORD_PATH, 'utf8')) as MemoryValidityIntervalRecord;
    expect(record.config).toEqual(VALIDITY_INTERVAL_CONFIG);
    expect(record.readings.n).toBe(2486);
    expect(record.readings.lanes['longmemeval-s']).toEqual({
      n: 500,
      datedNotes: 5229,
      rowsWithDatedNotes: 500,
      rowsWithMatchingNotes: 496,
      rowsWithMultiDate: 467,
      goldPresent: 239,
      goldInLatest: 139,
      goldInOldest: 92,
      goldOnlyOlder: 100,
      goldOnlyNewer: 147,
      correctBefore: 401,
      correctGoldPresent: 212,
      correctGoldOnlyOlder: 87,
      correctGoldOnlyNewer: 136,
      latestOnlyRetained: 314,
      oldestOnlyRetained: 265,
      intervalRetained: 401,
      latestOnlyLossPp: 17.4,
      oldestOnlyLossPp: 27.2,
    });
    expect(record.readings.lanes.locomo10).toEqual({
      n: 1986,
      datedNotes: 159420,
      rowsWithDatedNotes: 1986,
      rowsWithMatchingNotes: 1816,
      rowsWithMultiDate: 1486,
      goldPresent: 431,
      goldInLatest: 169,
      goldInOldest: 153,
      goldOnlyOlder: 262,
      goldOnlyNewer: 278,
      correctBefore: 1047,
      correctGoldPresent: 383,
      correctGoldOnlyOlder: 235,
      correctGoldOnlyNewer: 244,
      latestOnlyRetained: 812,
      oldestOnlyRetained: 803,
      intervalRetained: 1047,
      latestOnlyLossPp: 11.8328,
      oldestOnlyLossPp: 12.286,
    });
    expect(record.readings.groups.find((group) => group.group === 'longmemeval-s:knowledge-update')).toEqual({
      group: 'longmemeval-s:knowledge-update',
      n: 78,
      correct: 73,
      goldPresent: 62,
      goldOnlyOlder: 17,
      goldOnlyNewer: 46,
    });
    expect(Object.values(record.verdicts).every((value) => value === true)).toBe(true);
  });

  it('binds the fixture to the R395 and R392 records and both official fixtures', () => {
    const { text, input } = fixtureInput();
    const record = JSON.parse(readFileSync(RECORD_PATH, 'utf8')) as MemoryValidityIntervalRecord;
    expect(record.source.sha256).toBe(sha256(text));
    const lmeSource = record.sources.find((source) => source.lane === 'longmemeval-s')!;
    const locomoSource = record.sources.find((source) => source.lane === 'locomo10')!;
    expect(lmeSource.recordSha256).toBe(sha256(readFileSync(LME_RECORD_PATH, 'utf8')));
    expect(locomoSource.recordSha256).toBe(sha256(readFileSync(LOCOMO_RECORD_PATH, 'utf8')));
    expect(lmeSource.arm).toBe('cortex-notes-window-stem-time-polarity');
    expect(locomoSource.arm).toBe('cortex-notes-window-stem-concise-time');
    expect(lmeSource.fixtureSha256).toBe('fbad039f9f0d0a80e5661d4cf813ba75df67e4e910aee270d3fe50b955967211');
    expect(locomoSource.fixtureSha256).toBe(
      'aae63643df2ff7cdba0c020e06dcc2a0ff40b8d88246c8e738608433127c5cf7',
    );
    expect(input.rows.filter((row) => row.lane === 'longmemeval-s')).toHaveLength(500);
    expect(input.rows.filter((row) => row.lane === 'locomo10')).toHaveLength(1986);
    expect(input.rows.some((row) => row.multiDate)).toBe(true);
    expect(input.rows.some((row) => row.goldOnlyOlder)).toBe(true);
    expect(input.rows.some((row) => row.goldOnlyNewer)).toBe(true);
  });
});
