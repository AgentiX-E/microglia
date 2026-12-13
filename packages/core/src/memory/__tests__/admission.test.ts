import { describe, expect, it } from 'vitest';
import {
  MIN_EVIDENCE,
  assessRead,
  assessWrite,
  tally,
  type MemoryCandidate,
  type Observation,
} from '../admission.js';

const helped = (questionId: string, schemaSignature?: string): Observation => ({
  questionId,
  outcome: 'helped',
  schemaSignature,
});
const harmed = (questionId: string, schemaSignature?: string): Observation => ({
  questionId,
  outcome: 'harmed',
  schemaSignature,
});
const neutral = (questionId: string, schemaSignature?: string): Observation => ({
  questionId,
  outcome: 'neutral',
  schemaSignature,
});

const candidate = (overrides: Partial<MemoryCandidate> = {}): MemoryCandidate => ({
  id: 'k_1',
  family: 'f_1',
  kind: 'declarative',
  premise: 'when the column is numeric',
  schemaSignature: 'sig:a',
  observations: [helped('q1'), helped('q2'), helped('q3')],
  ...overrides,
});

describe('tally', () => {
  it('counts nothing for an empty record', () => {
    expect(tally([])).toEqual({ evidence: 0, helped: 0, harmed: 0, conflicted: 0 });
  });

  it('treats two draws on one question as one observation', () => {
    const result = tally([helped('q1'), helped('q1')]);
    expect(result.evidence).toBe(1);
    expect(result.helped).toBe(1);
  });

  it('flags a question whose sign depends on something the memory does not name', () => {
    const result = tally([helped('q1'), harmed('q1'), helped('q2')]);
    expect(result).toEqual({ evidence: 2, helped: 2, harmed: 1, conflicted: 1 });
  });

  it('counts a neutral question as evidence but in neither column', () => {
    const result = tally([neutral('q1'), helped('q2')]);
    expect(result).toEqual({ evidence: 2, helped: 1, harmed: 0, conflicted: 0 });
  });
});

describe('assessWrite', () => {
  it('admits a claim with enough independent evidence, a premise and a positive sign', () => {
    const result = assessWrite(candidate());
    expect(result).toEqual({ admitted: true, reasons: [], evidence: 3, helped: 3, harmed: 0, conflicted: 0 });
  });

  it('refuses a claim that rests on fewer than the minimum number of questions', () => {
    const result = assessWrite(candidate({ observations: [helped('q1'), helped('q2')] }));
    expect(MIN_EVIDENCE).toBe(3);
    expect(result.admitted).toBe(false);
    expect(result.reasons).toEqual(['thin-evidence']);
  });

  it.each([
    ['an absent premise', undefined],
    ['a null premise', null],
    ['an empty premise', ''],
    ['a whitespace premise', '   '],
  ])('refuses %s', (_label, premise) => {
    const result = assessWrite(candidate({ premise }));
    expect(result.reasons).toContain('no-premise');
  });

  it('refuses a claim that harmed more questions than it helped', () => {
    const result = assessWrite(
      candidate({ observations: [helped('q1'), harmed('q2'), harmed('q3')] }),
    );
    expect(result.reasons).toEqual(['net-nonpositive']);
  });

  it('refuses a claim that helped exactly as often as it harmed', () => {
    const result = assessWrite(
      candidate({ observations: [helped('q1'), harmed('q2'), neutral('q3')] }),
    );
    expect(result.reasons).toEqual(['net-nonpositive']);
  });

  it('names every rule that fired, in reading order', () => {
    const result = assessWrite(
      candidate({ premise: '', observations: [harmed('q1')] }),
    );
    expect(result.reasons).toEqual(['thin-evidence', 'no-premise', 'net-nonpositive']);
    expect(result.admitted).toBe(false);
  });
});

describe('assessRead', () => {
  it('lets a declarative claim travel to any schema', () => {
    expect(assessRead(candidate(), 'sig:other').admitted).toBe(true);
  });

  it('lets a procedural claim travel to any schema', () => {
    expect(assessRead(candidate({ kind: 'procedural' }), null).admitted).toBe(true);
  });

  it('admits an aggregate claim on the schema it was induced on', () => {
    const result = assessRead(candidate({ kind: 'aggregate' }), 'sig:a');
    expect(result).toEqual({ admitted: true, reasons: [], evidence: 3, helped: 3, harmed: 0, conflicted: 0 });
  });

  it('refuses an aggregate claim on another schema', () => {
    const result = assessRead(candidate({ kind: 'aggregate' }), 'sig:b');
    expect(result.reasons).toEqual(['schema-mismatch']);
  });

  it.each([
    ['the claim names no schema', null, 'sig:a'],
    ['the target names no schema', 'sig:a', null],
    ['the target schema is blank', 'sig:a', '  '],
  ])('treats a missing signature as a mismatch when %s', (_label, induced, target) => {
    const result = assessRead(candidate({ kind: 'aggregate', schemaSignature: induced }), target);
    expect(result.reasons).toEqual(['schema-mismatch']);
  });

  it('does not refuse a declarative claim for lacking a signature', () => {
    expect(assessRead(candidate({ schemaSignature: null }), 'sig:a').admitted).toBe(true);
  });
});
