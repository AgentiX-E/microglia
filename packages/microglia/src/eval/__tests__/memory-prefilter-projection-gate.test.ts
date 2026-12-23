import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  PROJECTION_CONFIG,
  PROJECTION_GATE_METRIC,
  PROJECTION_GATE_SCHEMA,
  PROJECTION_LIMITATIONS,
  buildMemoryPrefilterProjectionGate,
  checkMemoryPrefilterProjectionGate,
  memoryPrefilterProjectionLines,
  projectionSourceOf,
  validateProjectionInput,
  type MemoryPrefilterProjectionRecord,
  type ProjectionInput,
} from '../memory-prefilter-projection-gate.js';

const FIXTURE = resolve(__dirname, '../../../../../eval/fixtures/memory-prefilter-projection-gate.json');
const RECORD = resolve(__dirname, '../../../../../eval/results/poc-memory-prefilter-projection-r396.json');
const SHA = 'a'.repeat(64);

function sha256Hex(text: string): string {
  return createHash('sha256').update(text, 'utf8').digest('hex');
}

function smallInput(overrides: Partial<ProjectionInput> = {}): ProjectionInput {
  return {
    schema: PROJECTION_GATE_SCHEMA,
    source: { path: 'eval/fixtures/memory-prefilter-projection-gate.json', sha256: SHA },
    config: { ...PROJECTION_CONFIG },
    sources: [{ label: 'lexical', path: 'eval/results/poc-memory-lexical-prefilter-r392.json', sha256: SHA }],
    longmemeval: {
      lane: 'longmemeval-s',
      tasks: 500,
      paidK: 32,
      paidCharShare: 0.0969,
      paidCoverage: 0.9652,
      paidSemanticAccuracy: 0.792,
      baselineAccuracy: 0.772,
      paidPairedP: 0.1214,
      paidEmbeddingTokens: 6_216_709,
      paidEmbeddingCny: 3.1084,
      paidLlmCny: 2.4725,
      cheaperK: 16,
      cheaperCharShare: 0.0479,
      cheaperCoverage: 0.9241,
    },
    locomo: {
      lane: 'locomo10',
      tasks: 1986,
      defaultAccuracy: 0.5272,
      semanticAccuracy: 0.4773,
      poolEmbeddingTokens: 410_340,
      poolEmbeddingCny: 0.2052,
      llmCny: 3.7015,
      ks: [
        { k: 4, coverage: 0.702, charShare: 0.052 },
        { k: 8, coverage: 0.7829, charShare: 0.1036 },
        { k: 16, coverage: 0.8504, charShare: 0.2054 },
        { k: 32, coverage: 0.9115, charShare: 0.4049 },
      ],
    },
    reference: ['reference'],
    notes: ['note'],
    ...overrides,
  };
}

function realInput(): { input: ProjectionInput; fixtureSha: string; record: MemoryPrefilterProjectionRecord } {
  const fixtureText = readFileSync(FIXTURE, 'utf8');
  const fixtureSha = sha256Hex(fixtureText);
  const parsed = JSON.parse(fixtureText) as Omit<ProjectionInput, 'source'>;
  const input: ProjectionInput = {
    ...parsed,
    source: { path: 'eval/fixtures/memory-prefilter-projection-gate.json', sha256: fixtureSha },
  };
  const record = JSON.parse(readFileSync(RECORD, 'utf8')) as MemoryPrefilterProjectionRecord;
  return { input, fixtureSha, record };
}

describe('memory-prefilter-projection-gate module', () => {
  it('declares the schema, metric and limitations', () => {
    expect(PROJECTION_GATE_SCHEMA).toBe('microglia.memory-prefilter-projection-gate/1');
    expect(PROJECTION_GATE_METRIC).toBe('memory-prefilter-projection@cost-saving/1');
    expect(PROJECTION_LIMITATIONS).toHaveLength(4);
    expect(PROJECTION_LIMITATIONS.join(' ')).toContain('linear proxy');
  });

  it('projects the LongMemEval K=16 tier from the measured K=32 bill and coverage', () => {
    const record = buildMemoryPrefilterProjectionGate(smallInput(), SHA);
    expect(record.metric).toBe(PROJECTION_GATE_METRIC);
    expect(record.readings.longmemeval).toEqual({
      paidTotalCny: 5.5809,
      cheaperEmbeddingTokens: 3_073_069,
      cheaperEmbeddingCny: 1.5366,
      cheaperTotalCny: 4.0091,
      savingCny: 1.5718,
      savingShare: 0.2816,
      coverageLossPp: 4.11,
      deltaAccuracyPp: 2,
    });
    expect(record.verdicts).toMatchObject({
      paidTierGainSignificant: false,
      cheaperTierSavesCost: true,
      cheaperTierLosesCoverage: true,
      cheaperTierWorthPaying: false,
      rateMatchesBilling: true,
      replicationVerified: true,
    });
  });

  it('projects every LoCoMo shortlist width and reads the semantic gap', () => {
    const record = buildMemoryPrefilterProjectionGate(smallInput(), SHA);
    expect(record.readings.locomo.fullPoolTotalCny).toBe(3.9067);
    expect(record.readings.locomo.semanticGapPp).toBe(4.99);
    expect(record.readings.locomo.maxSavingCny).toBe(0.1945);
    expect(record.readings.locomo.maxSavingShare).toBe(0.0498);
    expect(record.readings.locomo.ks.map((row) => [row.k, row.projectedEmbeddingCny, row.totalCny])).toEqual([
      [4, 0.0107, 3.7122],
      [8, 0.0213, 3.7228],
      [16, 0.0421, 3.7436],
      [32, 0.0831, 3.7846],
    ]);
    expect(record.readings.locomo.ks.map((row) => row.savingShare)).toEqual([0.0498, 0.0471, 0.0417, 0.0313]);
    expect(record.verdicts).toMatchObject({
      semanticArmTrailsDefault: true,
      maxSavingBelowOneCny: true,
      maxSavingShareBelowThreshold: true,
      paidPrefilterJustified: false,
    });
  });

  it('reads a significant paid tier and a faster semantic arm as justifying the paid runs', () => {
    const record = buildMemoryPrefilterProjectionGate(
      smallInput({
        longmemeval: { ...smallInput().longmemeval, paidPairedP: 0.01, cheaperCoverage: 0.97 },
        locomo: {
          ...smallInput().locomo,
          semanticAccuracy: 0.6,
          ks: [{ k: 4, coverage: 0.702, charShare: 0.02 }],
        },
      }),
      SHA,
    );
    expect(record.verdicts).toMatchObject({
      paidTierGainSignificant: true,
      cheaperTierLosesCoverage: false,
      cheaperTierWorthPaying: true,
      semanticArmTrailsDefault: false,
      maxSavingShareBelowThreshold: false,
      paidPrefilterJustified: true,
    });
  });

  it('keeps an optional metric and hashes fixture bytes into a source descriptor', () => {
    const record = buildMemoryPrefilterProjectionGate(smallInput({ metric: 'custom@1' }), SHA);
    expect(record.metric).toBe('custom@1');
    expect(projectionSourceOf('a.json', 'text')).toEqual({ path: 'a.json', sha256: sha256Hex('text') });
  });

  it('refuses an input that drifts in schema, source, config or metric', () => {
    expect(() => validateProjectionInput(null, SHA)).toThrow('input must be an object');
    expect(() => validateProjectionInput({ ...smallInput(), schema: 'x' }, SHA)).toThrow('schema must be');
    expect(() => validateProjectionInput({ ...smallInput(), metric: '' }, SHA)).toThrow(
      'metric must be a non-empty string',
    );
    expect(() => validateProjectionInput({ ...smallInput(), source: null }, SHA)).toThrow('source must be an object');
    expect(() =>
      validateProjectionInput({ ...smallInput(), source: { path: '', sha256: SHA } }, SHA),
    ).toThrow('source.path must be a non-empty string');
    expect(() =>
      validateProjectionInput({ ...smallInput(), source: { path: 'p', sha256: 'b'.repeat(64) } }, SHA),
    ).toThrow('source.sha256 does not match fixture bytes');
    expect(() => validateProjectionInput({ ...smallInput(), config: null }, SHA)).toThrow(
      'config must be an object',
    );
    expect(() =>
      validateProjectionInput(
        { ...smallInput(), config: { ...PROJECTION_CONFIG, embeddingRateCnyPerMillionTokens: 1 } },
        SHA,
      ),
    ).toThrow('config.embeddingRateCnyPerMillionTokens must match the committed rate');
    expect(() =>
      validateProjectionInput({ ...smallInput(), config: { ...PROJECTION_CONFIG, maxSavingShare: 0.1 } }, SHA),
    ).toThrow('config.maxSavingShare must match the committed threshold');
  });

  it('validates the sources list', () => {
    const good = smallInput().sources[0]!;
    expect(() => validateProjectionInput({ ...smallInput(), sources: [] }, SHA)).toThrow(
      'sources must be a non-empty list',
    );
    expect(() => validateProjectionInput({ ...smallInput(), sources: [null] }, SHA)).toThrow(
      'sources[0] must be an object',
    );
    for (const field of ['label', 'path'] as const) {
      expect(() =>
        validateProjectionInput({ ...smallInput(), sources: [{ ...good, [field]: '' }] }, SHA),
      ).toThrow(`sources[0].${field} must be a non-empty string`);
    }
    expect(() =>
      validateProjectionInput({ ...smallInput(), sources: [{ ...good, sha256: 'short' }] }, SHA),
    ).toThrow('sources[0].sha256 must be a sha256 hex digest');
  });

  it('validates the LongMemEval inputs', () => {
    const good = smallInput().longmemeval;
    expect(() => validateProjectionInput({ ...smallInput(), longmemeval: null }, SHA)).toThrow(
      'longmemeval must be an object',
    );
    expect(() =>
      validateProjectionInput({ ...smallInput(), longmemeval: { ...good, lane: 'locomo10' } }, SHA),
    ).toThrow("longmemeval.lane must be 'longmemeval-s'");
    for (const field of ['tasks', 'paidK', 'cheaperK'] as const) {
      expect(() =>
        validateProjectionInput({ ...smallInput(), longmemeval: { ...good, [field]: 0 } }, SHA),
      ).toThrow(`longmemeval.${field} must be a positive integer`);
    }
    for (const field of ['paidCharShare', 'cheaperCharShare'] as const) {
      expect(() =>
        validateProjectionInput({ ...smallInput(), longmemeval: { ...good, [field]: 0 } }, SHA),
      ).toThrow(`longmemeval.${field} must be in (0, 1]`);
    }
    for (const field of [
      'paidCoverage',
      'cheaperCoverage',
      'paidSemanticAccuracy',
      'baselineAccuracy',
      'paidPairedP',
    ] as const) {
      expect(() =>
        validateProjectionInput({ ...smallInput(), longmemeval: { ...good, [field]: 1.5 } }, SHA),
      ).toThrow(`longmemeval.${field} must be in (0, 1]`);
    }
    for (const field of ['paidEmbeddingTokens', 'paidEmbeddingCny', 'paidLlmCny'] as const) {
      expect(() =>
        validateProjectionInput({ ...smallInput(), longmemeval: { ...good, [field]: 0 } }, SHA),
      ).toThrow(`longmemeval.${field} must be a positive number`);
    }
    expect(() =>
      validateProjectionInput({ ...smallInput(), longmemeval: { ...good, paidCharShare: 'x' } }, SHA),
    ).toThrow('longmemeval.paidCharShare must be a finite number');
  });

  it('validates the LoCoMo inputs', () => {
    const good = smallInput().locomo;
    expect(() => validateProjectionInput({ ...smallInput(), locomo: null }, SHA)).toThrow(
      'locomo must be an object',
    );
    expect(() =>
      validateProjectionInput({ ...smallInput(), locomo: { ...good, lane: 'x' } }, SHA),
    ).toThrow("locomo.lane must be 'locomo10'");
    expect(() =>
      validateProjectionInput({ ...smallInput(), locomo: { ...good, tasks: 0 } }, SHA),
    ).toThrow('locomo.tasks must be a positive integer');
    for (const field of ['defaultAccuracy', 'semanticAccuracy'] as const) {
      expect(() =>
        validateProjectionInput({ ...smallInput(), locomo: { ...good, [field]: 2 } }, SHA),
      ).toThrow(`locomo.${field} must be in (0, 1]`);
    }
    for (const field of ['poolEmbeddingTokens', 'poolEmbeddingCny', 'llmCny'] as const) {
      expect(() =>
        validateProjectionInput({ ...smallInput(), locomo: { ...good, [field]: -1 } }, SHA),
      ).toThrow(`locomo.${field} must be a positive number`);
    }
    expect(() =>
      validateProjectionInput({ ...smallInput(), locomo: { ...good, ks: [] } }, SHA),
    ).toThrow('locomo.ks must be a non-empty list');
    expect(() =>
      validateProjectionInput({ ...smallInput(), locomo: { ...good, ks: [null] } }, SHA),
    ).toThrow('locomo.ks[0] must be an object');
    expect(() =>
      validateProjectionInput({
        ...smallInput(),
        locomo: { ...good, ks: [{ k: 0, coverage: 0.5, charShare: 0.1 }] },
      }, SHA),
    ).toThrow('locomo.ks[0].k must be a positive integer');
    expect(() =>
      validateProjectionInput({
        ...smallInput(),
        locomo: { ...good, ks: [{ k: 4, coverage: 2, charShare: 0.1 }] },
      }, SHA),
    ).toThrow('locomo.ks[0].coverage must be in (0, 1]');
    expect(() =>
      validateProjectionInput({
        ...smallInput(),
        locomo: { ...good, ks: [{ k: 4, coverage: 0.5, charShare: 0 }] },
      }, SHA),
    ).toThrow('locomo.ks[0].charShare must be in (0, 1]');
  });

  it('validates reference and notes as string lists', () => {
    expect(() => validateProjectionInput({ ...smallInput(), reference: [1] }, SHA)).toThrow(
      'reference must be a list of strings',
    );
    expect(() => validateProjectionInput({ ...smallInput(), notes: 'note' }, SHA)).toThrow(
      'notes must be a list of strings',
    );
  });

  it('checks a record against its recomputation and refuses drift', () => {
    const input = smallInput();
    const record = buildMemoryPrefilterProjectionGate(input, SHA);
    expect(() => checkMemoryPrefilterProjectionGate(record, input, SHA)).not.toThrow();
    expect(() =>
      checkMemoryPrefilterProjectionGate({ ...record, schema: 'other' }, input, SHA),
    ).toThrow('record schema mismatch');
    expect(() =>
      checkMemoryPrefilterProjectionGate(
        { ...record, readings: { ...record.readings, locomo: { ...record.readings.locomo, maxSavingCny: 9 } } },
        input,
        SHA,
      ),
    ).toThrow('memory-prefilter-projection: the record does not recompute from its inputs');
  });

  it('renders the readback lines from the record', () => {
    const record = buildMemoryPrefilterProjectionGate(smallInput(), SHA);
    const lines = memoryPrefilterProjectionLines(record);
    expect(lines).toHaveLength(7);
    expect(lines[0]).toContain('cheaperK16Total=4.0091');
    expect(lines[1]).toContain('semanticGapPp=4.99');
    expect(lines[2]).toContain('k=4 coverage=0.7020');
    expect(lines[6]).toContain('paidPrefilterJustified=false');
    expect(lines[6]).toContain('replicationVerified=true');
  });
});

describe('committed R396 record', () => {
  it('recomputes byte for byte from the committed fixture', () => {
    const { input, fixtureSha, record } = realInput();
    expect(record.source.sha256).toBe(fixtureSha);
    checkMemoryPrefilterProjectionGate(record, input, fixtureSha);
    expect(record.sources).toHaveLength(6);
    expect(record.readings.longmemeval.cheaperEmbeddingCny).toBe(1.5366);
    expect(record.readings.locomo.maxSavingCny).toBe(0.1945);
    expect(record.verdicts).toMatchObject({
      paidTierGainSignificant: false,
      cheaperTierWorthPaying: false,
      paidPrefilterJustified: false,
      rateMatchesBilling: true,
      replicationVerified: true,
    });
  });
});
