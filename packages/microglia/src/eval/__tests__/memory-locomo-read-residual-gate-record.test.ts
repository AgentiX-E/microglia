import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  READ_RESIDUAL_BUCKETS,
  READ_RESIDUAL_CONFIG,
  READ_RESIDUAL_LIMITATIONS,
  checkReadResidualGate,
  readResidualGateLines,
  type MemoryReadResidualRecord,
  type ReadResidualInput,
} from '../memory-locomo-read-residual-gate.js';

const FIXTURE_PATH = resolve(__dirname, '../../../../../eval/fixtures/memory-locomo-read-residual-gate.json');
const RECORD_PATH = resolve(__dirname, '../../../../../eval/results/poc-memory-locomo-read-residual-gate-r416.json');
const R392_RECORD_PATH = resolve(__dirname, '../../../../../eval/results/poc-memory-lane-full-locomo-window-r392.json');
const R413_FIXTURE_PATH = resolve(__dirname, '../../../../../eval/fixtures/memory-locomo-rescue-dispatch-gate.json');
const R413_RECORD_PATH = resolve(__dirname, '../../../../../eval/results/poc-memory-locomo-rescue-dispatch-gate-r413.json');
const R415_FIXTURE_PATH = resolve(__dirname, '../../../../../eval/fixtures/memory-locomo-raw-evidence-gate.json');
const R415_RECORD_PATH = resolve(__dirname, '../../../../../eval/results/poc-memory-locomo-raw-evidence-gate-r415.json');

function sha256(text: string): string {
  return createHash('sha256').update(text, 'utf8').digest('hex');
}

function fixtureInput(): { readonly text: string; readonly input: ReadResidualInput } {
  const text = readFileSync(FIXTURE_PATH, 'utf8');
  const parsed = JSON.parse(text) as Omit<ReadResidualInput, 'source'>;
  return {
    text,
    input: {
      ...parsed,
      source: { path: 'eval/fixtures/memory-locomo-read-residual-gate.json', sha256: sha256(text) },
    },
  };
}

describe('R416 read-residual record', () => {
  it('recomputes the committed record byte for byte from the fixture', () => {
    const { text, input } = fixtureInput();
    const recordText = readFileSync(RECORD_PATH, 'utf8');
    const record = JSON.parse(recordText) as MemoryReadResidualRecord;
    checkReadResidualGate(record, input, sha256(text));
    expect(JSON.stringify(record)).toBe(JSON.stringify(JSON.parse(recordText)));
    expect(sha256(text)).toBe('51b5d9323d070a19fa8b5e6d2f1db3833ed285f84c561aad25309f0acd4ca9e1');
    expect(sha256(recordText)).toBe('d94eecdc939c2bc47746eefbf77209ca713583e7e50413fd781a76b69ad5ce6e');
    expect(record.limitations).toHaveLength(4);
    expect(record.limitations).toEqual(READ_RESIDUAL_LIMITATIONS);
    expect(readResidualGateLines(record)).toHaveLength(6);
    expect(input.rows).toHaveLength(1986);
  });

  it('reads the residual error taxonomy over the official LoCoMo split', () => {
    const record = JSON.parse(readFileSync(RECORD_PATH, 'utf8')) as MemoryReadResidualRecord;
    expect(record.config).toEqual(READ_RESIDUAL_CONFIG);
    expect(record.readings.n).toBe(1986);
    expect(record.readings.baseCorrect).toBe(1047);
    expect(record.readings.baseAccuracy).toBe(0.5272);
    expect(record.readings.finalCorrect).toBe(1208);
    expect(record.readings.finalAccuracy).toBe(0.6083);
    expect(record.readings.sotaReferenceAccuracy).toBe(0.947);
    expect(record.readings.gapToSotaPp).toBe(33.87);
    expect(record.readings.residualErrors).toBe(778);
    expect(record.readings.residualShare).toBe(0.3917);
    expect(record.readings.policyLoss).toBe(86);
    expect(record.readings.answerTrimCandidates).toBe(89);
    expect(record.readings.exactGoldSubstring).toBe(9);
    expect(record.readings.goldStemsMajority).toBe(80);
    expect(record.readings.goldStemsPartial).toBe(187);
    expect(record.readings.goldStemsNone).toBe(239);
    expect(record.readings.abstentionReplies).toBe(24);
    expect(record.readings.goldless).toBe(4);
    expect(record.readings.adversarialUnflagged).toBe(117);
    expect(record.readings.adversarialReleased).toBe(29);
    expect(record.readings.adversarialOutside).toBe(3);
    expect(record.readings.adversarialErrors).toBe(149);
    expect(record.readings.packAvailableErrors).toBe(520);
    expect(record.readings.packAvailableAmongResidual).toBe(0.6684);
    expect(record.readings.citationMissingErrors).toBe(226);
    expect(record.readings.buckets.map((entry) => entry.bucket)).toEqual([...READ_RESIDUAL_BUCKETS]);
    expect(record.readings.buckets).toEqual([
      { bucket: 'policy_loss', n: 86, share: 0.1105, packAvailable: 80 },
      { bucket: 'exact_gold_substring', n: 9, share: 0.0116, packAvailable: 8 },
      { bucket: 'gold_stems_majority', n: 80, share: 0.1028, packAvailable: 79 },
      { bucket: 'gold_stems_partial', n: 187, share: 0.2404, packAvailable: 168 },
      { bucket: 'gold_stems_none', n: 239, share: 0.3072, packAvailable: 167 },
      { bucket: 'abstention_reply', n: 24, share: 0.0308, packAvailable: 17 },
      { bucket: 'goldless', n: 4, share: 0.0051, packAvailable: 0 },
      { bucket: 'adversarial_unflagged', n: 117, share: 0.1504, packAvailable: 0 },
      { bucket: 'adversarial_released', n: 29, share: 0.0373, packAvailable: 1 },
      { bucket: 'adversarial_outside', n: 3, share: 0.0039, packAvailable: 0 },
    ]);
    expect(record.readings.categories).toEqual([
      { category: 1, n: 282, residual: 180, policyLoss: 18, exactGoldSubstring: 1, goldStemsMajority: 26, goldStemsPartial: 67, goldStemsNone: 58, abstentionReply: 6, goldless: 4, adversarial: 0 },
      { category: 2, n: 321, residual: 137, policyLoss: 12, exactGoldSubstring: 4, goldStemsMajority: 34, goldStemsPartial: 43, goldStemsNone: 39, abstentionReply: 5, goldless: 0, adversarial: 0 },
      { category: 3, n: 96, residual: 68, policyLoss: 5, exactGoldSubstring: 0, goldStemsMajority: 1, goldStemsPartial: 13, goldStemsNone: 45, abstentionReply: 4, goldless: 0, adversarial: 0 },
      { category: 4, n: 841, residual: 244, policyLoss: 51, exactGoldSubstring: 4, goldStemsMajority: 19, goldStemsPartial: 64, goldStemsNone: 97, abstentionReply: 9, goldless: 0, adversarial: 0 },
      { category: 5, n: 446, residual: 149, policyLoss: 0, exactGoldSubstring: 0, goldStemsMajority: 0, goldStemsPartial: 0, goldStemsNone: 0, abstentionReply: 0, goldless: 0, adversarial: 149 },
    ]);
    expect(record.verdicts).toEqual({
      rowsAligned: true,
      baseMatchesRecordedScore: true,
      finalMatchesStagedGate: true,
      residualMatchesStagedGate: true,
      bucketsPartitionResidual: true,
      packAvailableMatchesRawEvidence: true,
      policyLossMatchesAnswerableLoss: true,
      answerTrimCandidatesAboveZero: true,
      selectionCandidatesAboveZero: true,
      mostResidualPackAvailable: true,
      adversarialUnflaggedDominates: true,
      replicationVerified: true,
    });
  });

  it('binds the fixture to the R392, R413 and R415 records', () => {
    const { text, input } = fixtureInput();
    const record = JSON.parse(readFileSync(RECORD_PATH, 'utf8')) as MemoryReadResidualRecord;
    expect(record.source.sha256).toBe(sha256(text));
    const r392 = record.sources[0]!;
    expect(r392.record).toBe('eval/results/poc-memory-lane-full-locomo-window-r392.json');
    expect(r392.recordSha256).toBe(sha256(readFileSync(R392_RECORD_PATH, 'utf8')));
    expect(r392.fixtureSha256).toBe('aae63643df2ff7cdba0c020e06dcc2a0ff40b8d88246c8e738608433127c5cf7');
    expect(r392.derivedBy).toContain('memory-locomo-read-residual-gate');
    const r413 = record.sources[1]!;
    expect(r413.recordSha256).toBe(sha256(readFileSync(R413_RECORD_PATH, 'utf8')));
    expect(r413.fixtureSha256).toBe(sha256(readFileSync(R413_FIXTURE_PATH, 'utf8')));
    const r415 = record.sources[2]!;
    expect(r415.recordSha256).toBe(sha256(readFileSync(R415_RECORD_PATH, 'utf8')));
    expect(r415.fixtureSha256).toBe(sha256(readFileSync(R415_FIXTURE_PATH, 'utf8')));
    expect(r415.derivedBy).toContain('memory-locomo-read-residual-gate');
    expect(input.rows.filter((row) => row.baseCorrect).length).toBe(1047);
    expect(input.rows.filter((row) => row.finalCorrect).length).toBe(1208);
    expect(input.rows.filter((row) => row.packAvailable && !row.finalCorrect).length).toBe(520);
  });
});
