import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  PREMISE_LOCOMO_CONFIG,
  checkMemoryPremiseLocomoGate,
  memoryPremiseLocomoLines,
  type MemoryPremiseLocomoRecord,
  type PremiseLocomoInput,
} from '../memory-locomo-premise-gate.js';

const FIXTURE_PATH = resolve(__dirname, '../../../../../eval/fixtures/memory-locomo-premise-gate.json');
const RECORD_PATH = resolve(__dirname, '../../../../../eval/results/poc-memory-locomo-premise-gate-r399.json');
const WINDOW_PATH = resolve(
  __dirname,
  '../../../../../eval/results/poc-memory-lane-full-locomo-window-r392.json',
);

function sha256(text: string): string {
  return createHash('sha256').update(text, 'utf8').digest('hex');
}

function fixtureInput(): { readonly text: string; readonly input: PremiseLocomoInput } {
  const text = readFileSync(FIXTURE_PATH, 'utf8');
  const parsed = JSON.parse(text) as Omit<PremiseLocomoInput, 'source'>;
  return {
    text,
    input: { ...parsed, source: { path: 'eval/fixtures/memory-locomo-premise-gate.json', sha256: sha256(text) } },
  };
}

describe('R399 LoCoMo premise record', () => {
  it('recomputes the committed record byte for byte from the fixture', () => {
    const { text, input } = fixtureInput();
    const recordText = readFileSync(RECORD_PATH, 'utf8');
    const record = JSON.parse(recordText) as MemoryPremiseLocomoRecord;
    checkMemoryPremiseLocomoGate(record, input, sha256(text));
    expect(JSON.stringify(record)).toBe(JSON.stringify(JSON.parse(recordText)));
    expect(sha256(text)).toBe('b75ce943bec1c30a475fb80577efa88b4387f206787a0786d08c45a8d4c90354');
    expect(sha256(recordText)).toBe('e214c40d4a6ec213dc834544c99f054ebc732965d0639c38c72935e54204b00e');
    expect(record.limitations).toHaveLength(4);
    expect(memoryPremiseLocomoLines(record)).toHaveLength(10);
    expect(input.rows).toHaveLength(1986);
  });

  it('reads the adversarial headroom, the three feature AUCs and the three rule deltas', () => {
    const record = JSON.parse(readFileSync(RECORD_PATH, 'utf8')) as MemoryPremiseLocomoRecord;
    expect(record.config).toEqual(PREMISE_LOCOMO_CONFIG);
    expect(record.readings).toEqual({
      n: 1986,
      answerable: {
        n: 1540,
        correct: 997,
        accuracy: 0.6474,
        meanSupport: 0.9273,
        meanGrounding: 0.9578,
        namedSpeaker: 1371,
        attributionFlagged: 361,
        abstained: 14,
      },
      adversarial: {
        n: 446,
        correct: 50,
        accuracy: 0.1121,
        meanSupport: 0.9103,
        meanGrounding: 0.8679,
        namedSpeaker: 442,
        attributionFlagged: 306,
        abstained: 50,
      },
      adversarialMatchedAnswer: 254,
      answerableAbstained: 14,
      features: [
        { name: 'support', auc: 0.5454 },
        { name: 'grounding', auc: 0.5647 },
        { name: 'attribution', auc: 0.7258 },
      ],
      rules: [
        { name: 'supportBelowThreshold', flagged: 12, truePositives: 1, falsePositives: 11, deltaCorrect: -1, deltaPp: -0.0504 },
        { name: 'groundingBelowThreshold', flagged: 93, truePositives: 39, falsePositives: 54, deltaCorrect: -6, deltaPp: -0.3021 },
        { name: 'attributionMismatch', flagged: 667, truePositives: 306, falsePositives: 361, deltaCorrect: 58, deltaPp: 2.9204 },
      ],
      headroomPp: 19.9396,
    });
    expect(Object.values(record.verdicts).every((value) => value === true)).toBe(true);
  });

  it('binds the fixture to the R392 LoCoMo window record and the official fixture', () => {
    const { text, input } = fixtureInput();
    const record = JSON.parse(readFileSync(RECORD_PATH, 'utf8')) as MemoryPremiseLocomoRecord;
    expect(record.source.sha256).toBe(sha256(text));
    expect(record.sources[0]?.recordSha256).toBe(sha256(readFileSync(WINDOW_PATH, 'utf8')));
    expect(record.sources[0]?.fixtureSha256).toBe(
      'aae63643df2ff7cdba0c020e06dcc2a0ff40b8d88246c8e738608433127c5cf7',
    );
    expect(input.sources[0]?.derivedBy).toBe('pnpm eval:memory-locomo-premise-gate -- --derive');
    expect(input.rows.filter((row) => row.adversarial)).toHaveLength(446);
    expect(input.rows.filter((row) => row.category === 5 && row.correct)).toHaveLength(50);
    expect(input.rows.some((row) => row.replyAbstains)).toBe(true);
    expect(input.rows.some((row) => row.replyMatchesAdversarial)).toBe(true);
    expect(input.rows.some((row) => row.subjectMismatch)).toBe(true);
  });
});
