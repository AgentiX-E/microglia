/**
 * Tests for the R391 complete-evidence calibration gate.
 *
 * The committed fixture is recomputed byte for byte, the totals and per-stratum gaps are pinned,
 * every verdict is flipped on its own rows, null cells stay explicit, and every refusal branch is
 * exercised.
 */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  CC_COVERAGES,
  CC_LANES,
  COMPLETE_CALIBRATION_GATE_METRIC,
  COMPLETE_CALIBRATION_GATE_SCHEMA,
  buildMemoryCompleteCalibrationGate,
  ccSha256Hex,
  checkMemoryCompleteCalibrationGate,
  memoryCompleteCalibrationGateLines,
  validateCompleteCalibrationInput,
  type CcInput,
  type CcRow,
  type MemoryCompleteCalibrationRecord,
} from '../memory-complete-calibration-gate.js';

const FIXTURE = join(process.cwd(), 'eval', 'fixtures', 'memory-complete-calibration-gate.json');
const RECORD = join(process.cwd(), 'eval', 'results', 'poc-memory-complete-calibration-r391.json');

const FIXTURE_TEXT = readFileSync(FIXTURE, 'utf8');
const STORED = JSON.parse(readFileSync(RECORD, 'utf8')) as MemoryCompleteCalibrationRecord;

function input(): CcInput {
  const parsed = JSON.parse(FIXTURE_TEXT) as Omit<CcInput, 'source'>;
  return {
    ...parsed,
    source: { path: 'eval/fixtures/memory-complete-calibration-gate.json', sha256: ccSha256Hex(FIXTURE_TEXT) },
  } as CcInput;
}

function rowsOf(): CcRow[] {
  return input().rows.map((row) => ({ ...row }));
}

function buildRows(rows: readonly CcRow[]): MemoryCompleteCalibrationRecord {
  return buildMemoryCompleteCalibrationGate({ ...input(), rows } as CcInput);
}

function buildMutated(mutate: (copy: Record<string, unknown>) => void): MemoryCompleteCalibrationRecord {
  const copy = JSON.parse(FIXTURE_TEXT) as Record<string, unknown>;
  copy['source'] = {
    path: 'eval/fixtures/memory-complete-calibration-gate.json',
    sha256: ccSha256Hex(FIXTURE_TEXT),
  };
  mutate(copy);
  return buildMemoryCompleteCalibrationGate(copy as unknown as CcInput);
}

function setLane(rows: CcRow[], lane: CcRow['lane'], mutate: (row: CcRow) => CcRow): CcRow[] {
  return rows.map((row) => (row.lane === lane ? mutate(row) : row));
}

describe('the R391 complete-evidence calibration gate', () => {
  it('recomputes the committed R391 record byte for byte from its fixture', () => {
    const built = buildMemoryCompleteCalibrationGate(input());
    expect(JSON.stringify(STORED)).toBe(JSON.stringify(built));
    expect(STORED.schema).toBe(COMPLETE_CALIBRATION_GATE_SCHEMA);
    expect(STORED.metric).toBe(COMPLETE_CALIBRATION_GATE_METRIC);
    expect(STORED.sources).toHaveLength(2);
  });

  it('pins the complete-evidence totals on both lanes', () => {
    const lme = STORED.lanes['longmemeval-s'];
    expect(lme.n).toBe(500);
    expect(lme.correct).toBe(170);
    expect(lme.accuracy).toBe(0.34);
    expect(lme.wrong).toBe(330);
    expect(lme.complete).toBe(112);
    expect(lme.completeShare).toBe(0.224);
    expect(lme.completeCorrect).toBe(108);
    expect(lme.completeWrong).toBe(4);
    expect(lme.accuracyComplete).toBe(0.9643);
    expect(lme.completeWrongShare).toBe(0.0357);
    expect(lme.completeWrongOfAllWrong).toBe(0.0121);
    expect(lme.singleSessionComplete).toBe(103);
    expect(lme.highestCompleteStratum).toBe('multi-session');
    expect(lme.lowestCompleteStratum).toBe('single-session-preference');

    const locomo = STORED.lanes.locomo10;
    expect(locomo.n).toBe(1540);
    expect(locomo.correct).toBe(889);
    expect(locomo.accuracy).toBe(0.5773);
    expect(locomo.wrong).toBe(651);
    expect(locomo.complete).toBe(1054);
    expect(locomo.completeShare).toBe(0.6844);
    expect(locomo.completeCorrect).toBe(775);
    expect(locomo.completeWrong).toBe(279);
    expect(locomo.accuracyComplete).toBe(0.7353);
    expect(locomo.completeWrongShare).toBe(0.2647);
    expect(locomo.completeWrongOfAllWrong).toBe(0.4286);
    expect(locomo.singleSessionComplete).toBe(0);
    expect(locomo.highestCompleteStratum).toBe('single-hop');
    expect(locomo.lowestCompleteStratum).toBe('open-domain');
  });

  it('pins the coverage bands and per-stratum calibration gaps', () => {
    const lme = STORED.lanes['longmemeval-s'];
    expect(lme.coverage.complete).toEqual({ n: 112, correct: 108, accuracy: 0.9643, share: 0.224 });
    expect(lme.coverage.partial).toEqual({ n: 201, correct: 49, accuracy: 0.2438, share: 0.402 });
    expect(lme.coverage.none).toEqual({ n: 187, correct: 13, accuracy: 0.0695, share: 0.374 });
    expect(lme.strata['knowledge-update']).toMatchObject({
      n: 78,
      complete: 0,
      completeShare: 0,
      accuracyComplete: null,
      calibrationGapPp: null,
    });
    expect(lme.strata['multi-session']).toMatchObject({
      complete: 1,
      completeShare: 0.0075,
      accuracyComplete: 1,
      calibrationGapPp: 86.47,
    });
    expect(lme.strata['single-session-user']).toMatchObject({
      complete: 43,
      completeShare: 0.6143,
      accuracyComplete: 0.9535,
      calibrationGapPp: 29.64,
    });
    const locomo = STORED.lanes.locomo10;
    expect(locomo.coverage.partial).toEqual({ n: 196, correct: 72, accuracy: 0.3673, share: 0.1273 });
    expect(locomo.coverage.none).toEqual({ n: 290, correct: 42, accuracy: 0.1448, share: 0.1883 });
    expect(locomo.strata['multi-hop']).toMatchObject({
      n: 282,
      complete: 62,
      completeShare: 0.2199,
      accuracyComplete: 0.5806,
      calibrationGapPp: 23.66,
    });
    expect(locomo.strata['temporal-reasoning']).toMatchObject({
      complete: 237,
      accuracyComplete: 0.6329,
      calibrationGapPp: 9.08,
    });
    expect(locomo.strata['open-domain']).toMatchObject({ complete: 28, accuracyComplete: 0.3571 });
    expect(locomo.strata['single-hop']).toMatchObject({ complete: 727, accuracyComplete: 0.7964 });
    expect(Object.keys(lme.strata)).not.toContain('open-domain');
    expect(CC_LANES).toEqual(['longmemeval-s', 'locomo10']);
    expect(CC_COVERAGES).toEqual(['complete', 'partial', 'none']);
  });

  it('flags all sixteen calibration verdicts and prints a replication line', () => {
    const verdicts = STORED.verdicts;
    const falsy = Object.entries(verdicts).filter(([, value]) => value !== true);
    expect(falsy).toEqual([]);
    expect(Object.keys(verdicts)).toHaveLength(17);
    const lines = memoryCompleteCalibrationGateLines(STORED);
    expect(lines[0]).toBe('metric: memory-calibration@complete-accuracy-by-stratum/1');
    expect(lines.some((line) => line.startsWith('lane longmemeval-s:'))).toBe(true);
    expect(lines.some((line) => line === '  coverage complete: n=112 correct=108 accuracy=0.9643 share=0.224')).toBe(true);
    expect(lines.some((line) => line.startsWith('  stratum multi-hop: n=282 complete=62 (0.2199)'))).toBe(true);
    expect(lines).toContain('  highestComplete=single-hop lowestComplete=open-domain singleSessionComplete=0');
    expect(lines).toContain('verdict locomoTemporalCompleteBelowSixtyFive: true');
    expect(lines[lines.length - 1]).toBe('replicationVerified: true');
  });

  it('flips each LongMemEval verdict on LongMemEval rows alone', () => {
    const allCompleteWrong = buildRows(setLane(rowsOf(), 'longmemeval-s', (row) => (row.coverage === 'complete' ? { ...row, correct: false } : row)));
    expect(allCompleteWrong.verdicts.lmeCompleteAboveOverall).toBe(false);
    expect(allCompleteWrong.verdicts.lmeCompleteNearCeiling).toBe(false);
    expect(allCompleteWrong.verdicts.lmeCompleteWrongBelowTenth).toBe(false);
    expect(allCompleteWrong.verdicts.lmeCompleteAbovePartial).toBe(false);

    const knowledgeUpdateComplete = buildRows(
      rowsOf().map((row) =>
        row.lane === 'longmemeval-s' && row.stratum === 'knowledge-update' ? { ...row, coverage: 'complete', correct: true } : row,
      ),
    );
    expect(knowledgeUpdateComplete.verdicts.lmeKnowledgeUpdateNoComplete).toBe(false);
    expect(knowledgeUpdateComplete.verdicts.replicationVerified).toBe(false);

    const multiSessionComplete = buildRows(
      setLane(rowsOf(), 'longmemeval-s', (row) => (row.stratum === 'multi-session' ? { ...row, coverage: 'complete' } : row)),
    );
    expect(multiSessionComplete.verdicts.lmeMultiSessionCompleteBelowTenthShare).toBe(false);

    const temporalComplete = buildRows(
      setLane(rowsOf(), 'longmemeval-s', (row) => (row.stratum === 'temporal-reasoning' ? { ...row, coverage: 'complete', correct: true } : row)),
    );
    expect(temporalComplete.lanes['longmemeval-s'].strata['temporal-reasoning']?.complete).toBe(133);
    expect(temporalComplete.verdicts.lmeCompleteMostlySingleSession).toBe(false);

    const knowledgeUpdateDropped = buildRows(
      setLane(rowsOf(), 'longmemeval-s', (row) => (row.stratum === 'knowledge-update' ? { ...row, answerable: false } : row)),
    );
    expect(knowledgeUpdateDropped.lanes['longmemeval-s'].strata['knowledge-update']).toBeUndefined();
    expect(knowledgeUpdateDropped.verdicts.lmeKnowledgeUpdateNoComplete).toBe(true);

    const multiSessionDropped = buildRows(
      setLane(rowsOf(), 'longmemeval-s', (row) => (row.stratum === 'multi-session' ? { ...row, answerable: false } : row)),
    );
    expect(multiSessionDropped.lanes['longmemeval-s'].strata['multi-session']).toBeUndefined();
    expect(multiSessionDropped.verdicts.lmeMultiSessionCompleteBelowTenthShare).toBe(false);
  });

  it('flips each LoCoMo verdict on LoCoMo rows alone', () => {
    const completeWrong = buildRows(
      setLane(rowsOf(), 'locomo10', (row) => (row.coverage === 'complete' ? { ...row, correct: false } : row)),
    );
    expect(completeWrong.verdicts.locomoCompleteAboveOverall).toBe(false);
    expect(completeWrong.verdicts.locomoCompleteAbovePartial).toBe(false);
    expect(completeWrong.verdicts.locomoSingleHopHighestComplete).toBe(false);
    expect(completeWrong.lanes.locomo10.highestCompleteStratum).not.toBe('single-hop');

    const completeCleared = buildRows(
      setLane(rowsOf(), 'locomo10', (row) => (row.coverage === 'complete' ? { ...row, correct: true } : row)),
    );
    expect(completeCleared.verdicts.locomoCompleteWrongAboveQuarter).toBe(false);
    expect(completeCleared.verdicts.locomoCompleteWrongOfAllWrongAboveThird).toBe(false);

    const completeAllRight = buildRows(
      setLane(rowsOf(), 'locomo10', (row) => (row.coverage === 'complete' ? { ...row, correct: true } : row)),
    );
    expect(completeAllRight.verdicts.locomoOpenDomainCompleteBelowHalf).toBe(false);
    expect(completeAllRight.verdicts.locomoMultiHopCompleteBelowSixty).toBe(false);
    expect(completeAllRight.verdicts.locomoTemporalCompleteBelowSixtyFive).toBe(false);

    const nonePerfect = buildRows(
      setLane(rowsOf(), 'locomo10', (row) => {
        if (row.coverage === 'complete') return { ...row, correct: false };
        if (row.coverage === 'none') return { ...row, correct: true };
        return row;
      }),
    );
    expect(nonePerfect.verdicts.locomoCompleteAboveNone).toBe(false);

    const openDomainDropped = buildRows(
      rowsOf().map((row) => (row.lane === 'locomo10' && row.stratum === 'open-domain' ? { ...row, answerable: false } : row)),
    );
    expect(openDomainDropped.lanes.locomo10.strata['open-domain']).toBeUndefined();
    expect(openDomainDropped.verdicts.locomoOpenDomainCompleteBelowHalf).toBe(false);
  });

  it('keeps null cells explicit when a lane has no complete, no wrong or no partial rows', () => {
    const partialOnly = buildRows(
      rowsOf().map((row) => (row.lane === 'longmemeval-s' ? { ...row, coverage: 'partial' } : row)),
    );
    const lme = partialOnly.lanes['longmemeval-s'];
    expect(lme.complete).toBe(0);
    expect(lme.accuracyComplete).toBeNull();
    expect(lme.completeWrongShare).toBeNull();
    expect(lme.highestCompleteStratum).toBeNull();
    expect(lme.lowestCompleteStratum).toBeNull();
    expect(lme.coverage.complete.accuracy).toBeNull();
    expect(partialOnly.verdicts.lmeCompleteMostlySingleSession).toBe(false);
    expect(partialOnly.verdicts.lmeCompleteAboveOverall).toBe(false);

    const allCorrect = buildRows(rowsOf().map((row) => ({ ...row, correct: true })));
    expect(allCorrect.lanes['longmemeval-s'].wrong).toBe(0);
    expect(allCorrect.lanes['longmemeval-s'].completeWrongOfAllWrong).toBeNull();
    expect(allCorrect.verdicts.locomoCompleteWrongAboveQuarter).toBe(false);

    const noPartial = buildRows(
      rowsOf().map((row) => (row.lane === 'locomo10' && row.coverage === 'partial' ? { ...row, coverage: 'none' } : row)),
    );
    expect(noPartial.lanes.locomo10.coverage.partial).toEqual({ n: 0, correct: 0, accuracy: null, share: 0 });
    expect(noPartial.verdicts.locomoCompleteAbovePartial).toBe(false);
  });

  it('applies an explicit metric and falls back to the default when absent', () => {
    const custom = buildMutated((copy) => {
      copy['metric'] = 'memory-calibration@custom/1';
    });
    expect(custom.metric).toBe('memory-calibration@custom/1');
    const absent = buildMutated((copy) => {
      delete copy['metric'];
    });
    expect(absent.metric).toBe(COMPLETE_CALIBRATION_GATE_METRIC);
    expect(JSON.stringify(absent)).toBe(JSON.stringify({ ...STORED, metric: COMPLETE_CALIBRATION_GATE_METRIC }));
  });

  it('refuses every malformed input at the schema, source, sources and rows checks', () => {
    expect(() => validateCompleteCalibrationInput(null)).toThrow('input must be an object');
    expect(() => validateCompleteCalibrationInput('x')).toThrow('input must be an object');
    expect(() => buildMutated((copy) => { copy['schema'] = 'wrong'; })).toThrow('schema must be');
    expect(() => buildMutated((copy) => { copy['metric'] = ''; })).toThrow('metric must be a non-empty string');
    expect(() => buildMutated((copy) => { copy['metric'] = 7; })).toThrow('metric must be a non-empty string');
    expect(() => buildMutated((copy) => { copy['source'] = null; })).toThrow('source must be an object');
    expect(() => buildMutated((copy) => { (copy['source'] as Record<string, unknown>)['path'] = ''; })).toThrow('source.path must be');
    expect(() => buildMutated((copy) => { (copy['source'] as Record<string, unknown>)['path'] = 5; })).toThrow('source.path must be');
    expect(() => buildMutated((copy) => { (copy['source'] as Record<string, unknown>)['sha256'] = ''; })).toThrow('source.sha256 must be');
    expect(() => buildMutated((copy) => { (copy['source'] as Record<string, unknown>)['sha256'] = 5; })).toThrow('source.sha256 must be');
    expect(() => buildMutated((copy) => { copy['sources'] = [] as unknown[]; })).toThrow('sources must be a non-empty list');
    expect(() => buildMutated((copy) => { (copy['sources'] as unknown[]).push('x'); })).toThrow('source 2 must be an object');
    expect(() => buildMutated((copy) => { (copy['sources'] as Record<string, unknown>[])[0]!['lane'] = 'other'; })).toThrow("source 0 has unknown lane 'other'");
    expect(() => buildMutated((copy) => { (copy['sources'] as Record<string, unknown>[])[0]!['record'] = ''; })).toThrow('source 0.record must be a non-empty string');
    expect(() => buildMutated((copy) => { (copy['sources'] as Record<string, unknown>[])[1]!['recordSha256'] = 4; })).toThrow('source 1.recordSha256 must be');
    expect(() => buildMutated((copy) => { (copy['sources'] as Record<string, unknown>[])[0]!['fixture'] = ''; })).toThrow('source 0.fixture must be');
    expect(() => buildMutated((copy) => { (copy['sources'] as Record<string, unknown>[])[1]!['fixtureSha256'] = ''; })).toThrow('source 1.fixtureSha256 must be');
    expect(() => buildMutated((copy) => { (copy['sources'] as Record<string, unknown>[])[0]!['derivedBy'] = ''; })).toThrow('source 0.derivedBy must be');
    expect(() => buildMutated((copy) => { copy['sources'] = (copy['sources'] as unknown[]).filter((entry) => (entry as Record<string, unknown>)['lane'] !== 'locomo10'); })).toThrow('sources must include every lane');
    expect(() => buildMutated((copy) => { copy['rows'] = []; })).toThrow('rows must be a non-empty list');
    expect(() => buildMutated((copy) => { (copy['rows'] as unknown[]).push('x'); })).toThrow('row 2486 must be an object');
    expect(() => buildMutated((copy) => { (copy['rows'] as Record<string, unknown>[])[0]!['lane'] = 'other'; })).toThrow("row 0 has unknown lane 'other'");
    expect(() => buildMutated((copy) => { (copy['rows'] as Record<string, unknown>[])[0]!['stratum'] = 'open-domain'; })).toThrow("row 0 has unknown stratum 'open-domain'");
    expect(() => buildMutated((copy) => { (copy['rows'] as Record<string, unknown>[])[0]!['answerable'] = 1; })).toThrow('row 0.answerable must be a boolean');
    expect(() => buildMutated((copy) => { (copy['rows'] as Record<string, unknown>[])[0]!['correct'] = 'yes'; })).toThrow('row 0.correct must be a boolean');
    expect(() => buildMutated((copy) => { (copy['rows'] as Record<string, unknown>[])[0]!['coverage'] = 'all'; })).toThrow("row 0 has unknown coverage 'all'");
    expect(() => buildMutated((copy) => { copy['reference'] = ['ok', 3]; })).toThrow('reference must be a list of strings');
    expect(() => buildMutated((copy) => { copy['notes'] = 'not a list'; })).toThrow('notes must be a list of strings');
    expect(() => buildMutated((copy) => {
      const rows = copy['rows'] as Record<string, unknown>[];
      for (const row of rows) if (row['lane'] === 'longmemeval-s') row['answerable'] = false;
    })).toThrow("lane 'longmemeval-s' has no answerable rows");
  });

  it('refuses a non-record or drifted record on check', () => {
    const valid = input();
    expect(() => checkMemoryCompleteCalibrationGate(null as unknown as MemoryCompleteCalibrationRecord, valid)).toThrow('record schema mismatch');
    expect(() => checkMemoryCompleteCalibrationGate('x' as unknown as MemoryCompleteCalibrationRecord, valid)).toThrow('record schema mismatch');
    expect(() => checkMemoryCompleteCalibrationGate({ ...STORED, schema: 'other' } as unknown as MemoryCompleteCalibrationRecord, valid)).toThrow('record schema mismatch');
    expect(() => checkMemoryCompleteCalibrationGate({ ...STORED, verdicts: { ...STORED.verdicts, replicationVerified: false } }, valid)).toThrow('does not recompute');
    expect(() => checkMemoryCompleteCalibrationGate(STORED, valid)).not.toThrow();
  });
});
