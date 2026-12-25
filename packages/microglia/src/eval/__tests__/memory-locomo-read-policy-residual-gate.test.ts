import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  READ_POLICY_REFINEMENTS,
  READ_POLICY_RESIDUAL_CATEGORIES,
  READ_POLICY_RESIDUAL_CONFIG,
  READ_POLICY_RESIDUAL_LABELS,
  READ_POLICY_RESIDUAL_LIMITATIONS,
  READ_POLICY_RESIDUAL_METRIC,
  READ_POLICY_RESIDUAL_OUTCOMES,
  READ_POLICY_RESIDUAL_SCHEMA,
  buildReadPolicyResidualGate,
  checkReadPolicyResidualGate,
  readPolicyResidualGateLines,
  readPolicyResidualSha256,
  validateReadPolicyResidualInput,
  type MemoryReadPolicyResidualRecord,
  type ReadPolicyResidualInput,
  type ReadPolicyResidualRow,
} from '../memory-locomo-read-policy-residual-gate.js';

const FIXTURE_PATH = resolve(__dirname, '../../../../../eval/fixtures/memory-locomo-read-policy-residual-gate.json');
const SHA = 'a'.repeat(64);

function sha256(text: string): string {
  return createHash('sha256').update(text, 'utf8').digest('hex');
}

function fixtureText(): string {
  return readFileSync(FIXTURE_PATH, 'utf8');
}

function fixtureInput(): ReadPolicyResidualInput {
  const text = fixtureText();
  const parsed = JSON.parse(text) as Omit<ReadPolicyResidualInput, 'source'>;
  return {
    ...parsed,
    source: { path: 'eval/fixtures/memory-locomo-read-policy-residual-gate.json', sha256: sha256(text) },
  };
}

function cloneInput(): ReadPolicyResidualInput {
  return JSON.parse(JSON.stringify(fixtureInput())) as ReadPolicyResidualInput;
}

function baseRow(id: string, patch: Partial<ReadPolicyResidualRow> = {}): ReadPolicyResidualRow {
  return {
    id,
    category: 1,
    adversarial: false,
    baseCorrect: true,
    finalCorrect: true,
    flagged: false,
    checkLabel: null,
    rescueLabel: null,
    outcome: 'outside',
    maxNamed: 0,
    maxOther: 0,
    sumNamed: 0,
    sumOther: 0,
    cntNamed: 0,
    cntOther: 0,
    attestFull: false,
    replyTerms: 0,
    rescueEvidence: 0,
    replyInRescue: 0,
    ...patch,
  };
}

function flaggedRow(id: string, patch: Partial<ReadPolicyResidualRow> = {}): ReadPolicyResidualRow {
  return baseRow(id, {
    flagged: true,
    baseCorrect: false,
    finalCorrect: false,
    checkLabel: 'unsupported',
    rescueLabel: 'unsupported',
    outcome: 'abstained',
    maxNamed: 1,
    maxOther: 2,
    sumNamed: 2,
    sumOther: 4,
    cntNamed: 2,
    cntOther: 2,
    attestFull: true,
    replyTerms: 3,
    rescueEvidence: 2,
    replyInRescue: 2,
    ...patch,
  });
}

function paddedRows(rows: readonly ReadPolicyResidualRow[]): ReadPolicyResidualRow[] {
  const padded = [...rows];
  for (let index = padded.length; index < READ_POLICY_RESIDUAL_CONFIG.splitTasks; index += 1) {
    const category = READ_POLICY_RESIDUAL_CATEGORIES[index % 5]!;
    padded.push(baseRow(`pad-${String(index)}`, { category, adversarial: category === 5 }));
  }
  return padded;
}

function syntheticInput(rows: readonly ReadPolicyResidualRow[], overrides: Partial<ReadPolicyResidualInput> = {}): ReadPolicyResidualInput {
  return {
    schema: READ_POLICY_RESIDUAL_SCHEMA,
    source: { path: 'eval/fixtures/memory-locomo-read-policy-residual-gate.json', sha256: SHA },
    config: { ...READ_POLICY_RESIDUAL_CONFIG },
    sources: [
      {
        record: 'eval/results/poc-memory-lane-full-locomo-staged-r418.json',
        recordSha256: SHA,
        fixture: 'locomo-full.json',
        fixtureSha256: SHA,
        derivedBy: 'pnpm eval:memory-locomo-read-policy-residual-gate -- --derive',
      },
    ],
    rows: paddedRows(rows),
    reference: ['reference'],
    notes: ['note'],
    ...overrides,
  };
}

describe('memory-locomo-read-policy-residual module', () => {
  it('declares schema, metric, config, refinements and limitations', () => {
    expect(READ_POLICY_RESIDUAL_SCHEMA).toBe('microglia.memory-locomo-read-policy-residual-gate/1');
    expect(READ_POLICY_RESIDUAL_METRIC).toBe('memory-locomo-read-policy@residual-diagnosis/1');
    expect(READ_POLICY_RESIDUAL_CATEGORIES).toEqual([1, 2, 3, 4, 5]);
    expect(READ_POLICY_RESIDUAL_OUTCOMES).toEqual(['outside', 'released', 'abstained']);
    expect(READ_POLICY_RESIDUAL_LABELS).toEqual(['supported', 'unsupported', 'unparsed']);
    expect(READ_POLICY_REFINEMENTS).toHaveLength(11);
    expect(READ_POLICY_REFINEMENTS[0]).toBe('identity');
    expect(READ_POLICY_REFINEMENTS[7]).toBe('releaseReplyAtLeastEightTerms');
    expect(READ_POLICY_RESIDUAL_CONFIG.bestRefinement).toBe('releaseReplyAtLeastEightTerms');
    expect(READ_POLICY_RESIDUAL_CONFIG.oracleCorrect).toBe(1312);
    expect(READ_POLICY_RESIDUAL_LIMITATIONS).toHaveLength(4);
    expect(readPolicyResidualSha256('bytes')).toBe(sha256('bytes'));
  });

  it('sorts a flat unflagged split and guards zero denominators', () => {
    const rows: ReadPolicyResidualRow[] = [];
    for (let index = 0; index < READ_POLICY_RESIDUAL_CONFIG.splitTasks; index += 1) {
      rows.push(baseRow(`flat-${String(index)}`, { category: 1 }));
    }
    const record = buildReadPolicyResidualGate(syntheticInput(rows), SHA);
    expect(record.metric).toBe(READ_POLICY_RESIDUAL_METRIC);
    expect(record.readings.n).toBe(1986);
    expect(record.readings.residualErrors).toBe(0);
    expect(record.readings.buckets).toEqual({
      unflaggedWrong: 0,
      outsideFlaggedWrong: 0,
      releasedWrong: 0,
      abstainedAnswerableWrong: 0,
      policyLoss: 0,
    });
    expect(record.readings.decisionTable).toHaveLength(12);
    expect(record.readings.decisionTable[0]).toEqual({
      outcome: 'outside',
      baseCorrect: true,
      finalCorrect: true,
      n: 1986,
    });
    expect(record.readings.flagPrecision).toBe(0);
    expect(record.readings.flagRecall).toBe(0);
    expect(record.readings.oracle.flagSetCorrect).toBe(1986);
    expect(record.readings.oracle.oracleGain).toBe(0);
    expect(record.readings.refinements.every((entry) => entry.delta === 0)).toBe(true);
    expect(record.readings.bestRefinement).toBe('identity');
    expect(record.readings.refinementHeadroomThreshold).toBe(0);
    expect(record.verdicts.replicationVerified).toBe(false);
    expect(readPolicyResidualGateLines(record)).toHaveLength(6);
  });

  it('scores every refinement kind on a mixed synthetic split', () => {
    const rows: ReadPolicyResidualRow[] = [
      flaggedRow('loss', { baseCorrect: true, finalCorrect: false, outcome: 'abstained' }),
      flaggedRow('gain', {
        category: 5,
        adversarial: true,
        baseCorrect: false,
        finalCorrect: true,
        outcome: 'abstained',
        replyTerms: 9,
        replyInRescue: 3,
      }),
      flaggedRow('released', {
        checkLabel: 'unsupported',
        rescueLabel: 'supported',
        outcome: 'released',
        baseCorrect: true,
        finalCorrect: true,
      }),
      flaggedRow('supported', {
        checkLabel: 'supported',
        rescueLabel: null,
        outcome: 'outside',
        baseCorrect: true,
        finalCorrect: true,
      }),
      flaggedRow('empty-reply', {
        baseCorrect: false,
        finalCorrect: false,
        attestFull: false,
        replyTerms: 0,
        rescueEvidence: 0,
        replyInRescue: 0,
        maxNamed: 0,
        maxOther: 0,
      }),
      baseRow('answer-wrong', { baseCorrect: false, finalCorrect: false }),
      baseRow('adv-unflagged', {
        category: 5,
        adversarial: true,
        baseCorrect: false,
        finalCorrect: false,
      }),
      baseRow('outside-flagged', {
        flagged: true,
        checkLabel: 'supported',
        rescueLabel: null,
        outcome: 'outside',
        baseCorrect: false,
        finalCorrect: false,
        maxNamed: 1,
        maxOther: 1,
        sumNamed: 1,
        sumOther: 1,
        cntNamed: 1,
        cntOther: 1,
        attestFull: false,
        replyTerms: 1,
        rescueEvidence: 1,
        replyInRescue: 1,
      }),
    ];
    const record = buildReadPolicyResidualGate(syntheticInput(rows), SHA);
    const readings = record.readings;
    expect(readings.buckets).toEqual({
      unflaggedWrong: 2,
      outsideFlaggedWrong: 1,
      releasedWrong: 0,
      abstainedAnswerableWrong: 1,
      policyLoss: 1,
    });
    expect(readings.policyGain).toBe(1);
    expect(readings.stages.flagged).toBe(6);
    expect(readings.flagPrecision).toBe(0.1667);
    expect(readings.flagRecall).toBe(0.0025);
    expect(readings.unflaggedAdversarial.n).toBe(397);
    expect(readings.oracle.oracleGain).toBe(1);
    const byName = new Map(readings.refinements.map((entry) => [entry.name, entry]));
    expect(byName.get('identity')).toEqual({
      name: 'identity',
      kind: 'identity',
      keptFlagRows: null,
      finalCorrect: 1981,
      delta: 0,
      savedLosses: 0,
      lostGains: 0,
    });
    expect(byName.get('flagMarginAtLeastOne')).toEqual({
      name: 'flagMarginAtLeastOne',
      kind: 'flag',
      keptFlagRows: 4,
      finalCorrect: 1981,
      delta: 0,
      savedLosses: 0,
      lostGains: 0,
    });
    expect(byName.get('flagNamedZeroOnly')).toEqual({
      name: 'flagNamedZeroOnly',
      kind: 'flag',
      keptFlagRows: 0,
      finalCorrect: 1981,
      delta: 0,
      savedLosses: 1,
      lostGains: 1,
    });
    expect(byName.get('releaseReplyAtLeastEightTerms')).toEqual({
      name: 'releaseReplyAtLeastEightTerms',
      kind: 'release',
      keptFlagRows: null,
      finalCorrect: 1980,
      delta: -1,
      savedLosses: 0,
      lostGains: 1,
    });
    expect(readings.bestRefinement).toBe('identity');
    expect(readings.bestRefinementDelta).toBe(0);
    expect(record.verdicts.refinementTableOrdered).toBe(true);
  });

  it('recomputes the committed record and rejects a tampered copy', () => {
    const input = fixtureInput();
    const text = fixtureText();
    const record = buildReadPolicyResidualGate(input, sha256(text));
    expect(record.readings.flagPrecision).toBe(0.4588);
    expect(record.readings.oracle.oracleGain).toBe(117);
    expect(record.readings.bestRefinement).toBe('releaseReplyAtLeastEightTerms');
    expect(record.readings.bestRefinementDelta).toBe(2);
    expect(record.verdicts.replicationVerified).toBe(true);
    expect(() => checkReadPolicyResidualGate(record, input, sha256(text))).not.toThrow();
    const custom = buildReadPolicyResidualGate({ ...input, metric: 'custom-metric' }, sha256(text));
    expect(custom.metric).toBe('custom-metric');
    const tampered = JSON.parse(JSON.stringify(record)) as MemoryReadPolicyResidualRecord;
    (tampered.readings as { finalCorrect: number }).finalCorrect += 1;
    expect(() => checkReadPolicyResidualGate(tampered, input, sha256(text))).toThrow(/does not recompute/);
    const wrongSchema = { ...record, schema: 'other' } as unknown as MemoryReadPolicyResidualRecord;
    expect(() => checkReadPolicyResidualGate(wrongSchema, input, sha256(text))).toThrow(/schema mismatch/);
  });

  it('rejects every malformed input field', () => {
    const cases: ((input: ReadPolicyResidualInput) => void)[] = [
      (input) => {
        (input as { schema: string }).schema = 'other';
      },
      (input) => {
        input.source.sha256 = 'b'.repeat(64);
      },
      (input) => {
        input.source.sha256 = 'not-a-sha';
      },
      (input) => {
        (input as unknown as { config: unknown }).config = null;
      },
      (input) => {
        (input.config as { arm: string }).arm = 'other';
      },
      (input) => {
        (input as { sources: unknown }).sources = [];
      },
      (input) => {
        (input.sources as unknown[])[0] = null;
      },
      (input) => {
        (input.sources[0] as { record: string }).record = '';
      },
      (input) => {
        (input.sources[0] as { recordSha256: string }).recordSha256 = 'zz';
      },
      (input) => {
        (input.sources[0] as { fixture: string }).fixture = '';
      },
      (input) => {
        (input.sources[0] as { fixtureSha256: string }).fixtureSha256 = 'zz';
      },
      (input) => {
        (input.sources[0] as { derivedBy: string }).derivedBy = '';
      },
      (input) => {
        (input as { rows: unknown }).rows = null;
      },
      (input) => {
        input.rows = input.rows.slice(1);
      },
      (input) => {
        (input as { reference: unknown }).reference = [];
      },
      (input) => {
        (input as { reference: unknown }).reference = [''];
      },
      (input) => {
        (input as { notes: unknown }).notes = [];
      },
      (input) => {
        (input as { notes: unknown }).notes = [''];
      },
      (input) => {
        (input.rows[1] as { id: string }).id = input.rows[0]!.id;
      },
      (input) => {
        (input.rows as unknown[])[0] = null;
      },
      (input) => {
        (input.rows[0] as { id: string }).id = '';
      },
      (input) => {
        (input.rows[0] as { category: number }).category = 9;
      },
      (input) => {
        (input.rows[0] as { adversarial: unknown }).adversarial = 'yes';
      },
      (input) => {
        const row = input.rows.find((entry) => entry.category === 5)!;
        (row as { adversarial: boolean }).adversarial = false;
      },
      (input) => {
        (input.rows[0] as { baseCorrect: unknown }).baseCorrect = 'yes';
      },
      (input) => {
        (input.rows[0] as { finalCorrect: unknown }).finalCorrect = 'yes';
      },
      (input) => {
        (input.rows[0] as { flagged: unknown }).flagged = 'yes';
      },
      (input) => {
        const row = input.rows.find((entry) => entry.flagged)!;
        (row as { checkLabel: unknown }).checkLabel = 'maybe';
      },
      (input) => {
        const row = input.rows.find((entry) => entry.rescueLabel !== null)!;
        (row as { rescueLabel: unknown }).rescueLabel = 'maybe';
      },
      (input) => {
        (input.rows[0] as { outcome: unknown }).outcome = 'pending';
      },
      (input) => {
        const row = input.rows.find((entry) => !entry.flagged)!;
        (row as { checkLabel: string | null }).checkLabel = 'supported';
      },
      (input) => {
        const row = input.rows.find((entry) => entry.flagged)!;
        (row as { checkLabel: string | null }).checkLabel = null;
      },
      (input) => {
        const row = input.rows.find((entry) => entry.flagged && entry.checkLabel !== 'unsupported')!;
        (row as { outcome: string }).outcome = 'abstained';
      },
      (input) => {
        const row = input.rows.find((entry) => entry.flagged && entry.checkLabel === 'unsupported')!;
        (row as { rescueLabel: string | null }).rescueLabel = null;
      },
      (input) => {
        const row = input.rows.find((entry) => entry.rescueLabel === 'supported')!;
        (row as { outcome: string }).outcome = 'abstained';
      },
      (input) => {
        const row = input.rows.find((entry) => entry.rescueLabel === 'unsupported')!;
        (row as { outcome: string }).outcome = 'released';
      },
      (input) => {
        const row = input.rows.find((entry) => entry.outcome !== 'abstained')!;
        (row as { finalCorrect: boolean }).finalCorrect = !row.finalCorrect;
      },
      (input) => {
        (input.rows[0] as { maxNamed: number }).maxNamed = -1;
      },
      (input) => {
        const row = input.rows.find((entry) => entry.flagged)!;
        (row as { maxOther: number }).maxOther = 1.5;
      },
      (input) => {
        const row = input.rows.find((entry) => !entry.flagged)!;
        (row as { cntOther: number }).cntOther = 1;
      },
      (input) => {
        const row = input.rows.find((entry) => !entry.flagged)!;
        (row as { attestFull: boolean }).attestFull = true;
      },
      (input) => {
        const row = input.rows.find((entry) => !entry.flagged)!;
        (row as { replyTerms: number }).replyTerms = 1;
      },
      (input) => {
        const row = input.rows.find((entry) => !entry.flagged)!;
        (row as { rescueEvidence: number }).rescueEvidence = 1;
      },
      (input) => {
        const row = input.rows.find((entry) => !entry.flagged)!;
        (row as { replyInRescue: number }).replyInRescue = 1;
      },
      (input) => {
        const row = input.rows.find((entry) => entry.flagged)!;
        (row as { rescueEvidence: number }).rescueEvidence = 3;
      },
      (input) => {
        const row = input.rows.find((entry) => entry.flagged && entry.replyTerms > 0)!;
        (row as { replyInRescue: number }).replyInRescue = row.replyTerms + 1;
      },
      (input) => {
        const row = input.rows.find((entry) => entry.flagged && entry.replyTerms > 0)!;
        (row as { replyTerms: number }).replyTerms = 0;
        (row as { attestFull: boolean }).attestFull = true;
        (row as { replyInRescue: number }).replyInRescue = 0;
      },
      (input) => {
        const row = input.rows.find((entry) => entry.flagged && entry.rescueEvidence > 0)!;
        (row as { rescueEvidence: number }).rescueEvidence = 0;
        (row as { replyInRescue: number }).replyInRescue = 1;
      },
    ];
    for (const [index, mutate] of cases.entries()) {
      const input = cloneInput();
      const expectedSha = input.source.sha256;
      mutate(input);
      expect(() => validateReadPolicyResidualInput(input, expectedSha), `case ${String(index)}`).toThrow(RangeError);
    }
  });
});
