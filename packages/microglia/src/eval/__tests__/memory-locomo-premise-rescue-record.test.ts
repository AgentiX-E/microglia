import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  PREMISE_RESCUE_CONFIG,
  checkMemoryPremiseRescueGate,
  memoryPremiseRescueLines,
  type MemoryPremiseRescueRecord,
  type PremiseRescueInput,
  type PremiseRescueProbeRecord,
} from '../memory-locomo-premise-rescue.js';

const FIXTURE_PATH = resolve(__dirname, '../../../../../eval/fixtures/memory-locomo-premise-rescue-gate.json');
const RECORD_PATH = resolve(__dirname, '../../../../../eval/results/poc-memory-locomo-premise-rescue-gate-r404.json');
const PROBE_PATH = resolve(
  __dirname,
  '../../../../../eval/results/poc-memory-locomo-premise-rescue-probe-r404.json',
);
const R392_PATH = resolve(
  __dirname,
  '../../../../../eval/results/poc-memory-lane-full-locomo-window-r392.json',
);
const PARENT_FIXTURE_PATH = resolve(
  __dirname,
  '../../../../../eval/fixtures/memory-locomo-premise-check-gate.json',
);
const PARENT_RECORD_PATH = resolve(
  __dirname,
  '../../../../../eval/results/poc-memory-locomo-premise-check-r401.json',
);

function sha256(text: string): string {
  return createHash('sha256').update(text, 'utf8').digest('hex');
}

function fixtureInput(): { readonly text: string; readonly input: PremiseRescueInput } {
  const text = readFileSync(FIXTURE_PATH, 'utf8');
  const parsed = JSON.parse(text) as Omit<PremiseRescueInput, 'source'>;
  return {
    text,
    input: {
      ...parsed,
      source: { path: 'eval/fixtures/memory-locomo-premise-rescue-gate.json', sha256: sha256(text) },
    },
  };
}

describe('R404 premise rescue record', () => {
  it('recomputes the committed record byte for byte from the fixture', () => {
    const { text, input } = fixtureInput();
    const recordText = readFileSync(RECORD_PATH, 'utf8');
    const record = JSON.parse(recordText) as MemoryPremiseRescueRecord;
    checkMemoryPremiseRescueGate(record, input, sha256(text));
    expect(JSON.stringify(record)).toBe(JSON.stringify(JSON.parse(recordText)));
    expect(sha256(text)).toBe('6848bfa04a69c0dd89e5715436ecffe4774b8b4a655655544f5ad1cafa799c65');
    expect(sha256(recordText)).toBe('53a22aedbe0690baa920291766a1d3a13aad41174b318f883fd6bcb1cfc81165');
    expect(record.limitations).toHaveLength(4);
    expect(memoryPremiseRescueLines(record)).toHaveLength(8);
    expect(input.rows).toHaveLength(575);
  });

  it('reads the rescue rule gain over the parent check and all verdicts', () => {
    const record = JSON.parse(readFileSync(RECORD_PATH, 'utf8')) as MemoryPremiseRescueRecord;
    expect(record.config).toEqual(PREMISE_RESCUE_CONFIG);
    expect(record.readings).toEqual({
      n: 575,
      flaggedShare: 0.2895,
      adversarial: { n: 303, correctBefore: 27, supported: 29, unsupported: 274, unparsed: 0 },
      answerable: { n: 272, correctBefore: 159, supported: 116, unsupported: 156, unparsed: 0 },
      parentRule: {
        name: 'parentCheckRule',
        flagged: 575,
        gained: 276,
        lost: 159,
        deltaCorrect: 117,
        deltaPp: 5.8912,
        truePositives: 303,
        falsePositives: 272,
        precision: 0.527,
      },
      rescueRule: {
        name: 'rescueRule',
        flagged: 430,
        gained: 247,
        lost: 86,
        deltaCorrect: 161,
        deltaPp: 8.1067,
        truePositives: 274,
        falsePositives: 156,
        precision: 0.6372,
      },
      betterBy: 44,
      rescued: {
        n: 145,
        adversarial: 29,
        answerable: 116,
        answerableCorrect: 73,
        adversarialWrongBefore: 29,
        netGainVsParent: 44,
      },
      answerableRescueShare: 0.4265,
      adversarialAbstainShare: 0.9043,
      splitCorrectAfterRescue: 1208,
      probe: { calls: 575, promptTokens: 104908, cachedTokens: 0, completionTokens: 2155, usd: 0.017, cny: 0.1224 },
      probeCnyPerRescueRow: 0.0002,
    });
    expect(Object.values(record.verdicts).every((value) => value === true)).toBe(true);
  });

  it('binds the fixture to the R392 and R401 records, probe and official fixture', () => {
    const { text, input } = fixtureInput();
    const record = JSON.parse(readFileSync(RECORD_PATH, 'utf8')) as MemoryPremiseRescueRecord;
    const probeText = readFileSync(PROBE_PATH, 'utf8');
    const probe = JSON.parse(probeText) as PremiseRescueProbeRecord;
    expect(record.source.sha256).toBe(sha256(text));
    const source = record.sources[0]!;
    expect(source.recordSha256).toBe(sha256(readFileSync(R392_PATH, 'utf8')));
    expect(source.parentFixtureSha256).toBe(sha256(readFileSync(PARENT_FIXTURE_PATH, 'utf8')));
    expect(source.parentCheckRecordSha256).toBe(sha256(readFileSync(PARENT_RECORD_PATH, 'utf8')));
    expect(source.probeSha256).toBe(sha256(probeText));
    expect(source.fixture).toBe('locomo-full.json');
    expect(source.fixtureSha256).toBe(
      'aae63643df2ff7cdba0c020e06dcc2a0ff40b8d88246c8e738608433127c5cf7',
    );
    expect(source.probe).toBe('eval/results/poc-memory-locomo-premise-rescue-probe-r404.json');
    expect(probe.source.sha256).toBe(sha256(readFileSync(R392_PATH, 'utf8')));
    expect(probe.parent.sha256).toBe(sha256(readFileSync(PARENT_FIXTURE_PATH, 'utf8')));
    expect(probe.parent.rows).toBe(667);
    expect(probe.totals).toEqual({
      calls: 575,
      promptTokens: 104908,
      cachedTokens: 0,
      completionTokens: 2155,
      usd: 0.017,
      cny: 0.1224,
      supported: 145,
      unsupported: 430,
      unparsed: 0,
    });
    expect(Object.values(probe.verdicts).every((value) => value === true)).toBe(true);
    expect(input.rows.every((row) => row.category === 5 === row.adversarial)).toBe(true);
  });
});
