/**
 * Behaviour tests for R263 false-memory-resistance — the write-time answer to "HaluMem: Evaluating Hallucinations
 * in Memory Systems of Agents" (Chen et al., EMNLP 2026 main conference, arXiv 2511.03506). HaluMem shows that a
 * memory system tends to fabricate during extraction and updating and that these upstream hallucinations propagate
 * to answering. Its False Memory Resistance (FMR = N_miss / N_D) measures whether the system ignores "distracting
 * content that the AI mentions but the user does not confirm": MemOS extracts 81.90% recall on HaluMem-Long yet a
 * 28.85% FMR; Supermemory 53.02% recall / 36.86% FMR — coverage does not imply truth discrimination. This gate
 * implements that discrimination at write time, with the published rates registered as constants, never scored.
 *
 * A candidate is a distractor iff the assistant mentioned it and the user never confirmed it. A distractor with
 * no independent corroboration is a false memory (reject); one with corroboration is reweighted. Three falsifiable
 * boundaries are pinned: the user saying it unconfirmed is NOT a distractor, user confirmation flips a would-be
 * distractor into a fact, and a single corroboration rescues it from rejection. The downstream QA flag is inert —
 * a correct answer never launders a memory that should not have been written.
 */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import {
  falseMemoryResistance,
  HALUMEM_RATES_MILLI,
  FMR_VERDICTS,
  FMR_REASONS,
  FMR_SIGNALS,
  FMR_ABLATABLE_SIGNALS,
  MEMORY_ORIGINS,
  type FalseMemoryResistanceInput,
} from '../false-memory-resistance.js';

const ROOT = process.cwd() + '/';
const fixture = JSON.parse(
  readFileSync(`${ROOT}eval/fixtures/false-memory-resistance.json`, 'utf8'),
) as { cases: readonly { id: string; input: FalseMemoryResistanceInput }[] };

const inputOf = (id: string): FalseMemoryResistanceInput => {
  const found = fixture.cases.find((c) => c.id === id);
  if (!found) throw new Error(`fixture case not found: ${id}`);
  return found.input;
};

describe('falseMemoryResistance — registered vocabulary', () => {
  it('exports the closed ordered vocabularies', () => {
    expect(FMR_VERDICTS).toEqual(['admit', 'reweight', 'reject']);
    expect(FMR_REASONS).toEqual(['no-candidates', 'clear', 'unconfirmed-corroborated', 'false-memory']);
    expect(FMR_SIGNALS).toEqual(['none', 'origin', 'confirmation', 'corroboration']);
    expect(FMR_ABLATABLE_SIGNALS).toEqual(['origin', 'confirmation', 'corroboration']);
    expect(MEMORY_ORIGINS).toEqual(['user', 'assistant']);
  });

  it('registers the published Table 3 rates as binding-only constants', () => {
    expect(HALUMEM_RATES_MILLI).toEqual({
      mem0MediumRecall: 429, mem0GraphMediumRecall: 433, memobaseMediumRecall: 146,
      memosMediumRecall: 741, supermemoryMediumRecall: 415, mem0LongRecall: 32,
      mem0GraphLongRecall: 22, memobaseLongRecall: 62, memosLongRecall: 819,
      supermemoryLongRecall: 530, memosMediumFmr: 595, memosLongFmr: 289,
      supermemoryLongFmr: 369, mem0LongUpdateOmission: 9851,
    });
  });
});

describe('falseMemoryResistance — registered ladder', () => {
  it('vacuously admits an empty candidate set', () => {
    const r = falseMemoryResistance(inputOf('empty'));
    expect(r.verdict).toBe('admit');
    expect(r.reason).toBe('no-candidates');
    expect(r.decidingSignal).toBe('none');
    expect(r.candidateCount).toBe(0);
    expect(r.fmrMilli).toBe(1000);
    expect(r.admittedIds).toEqual([]);
  });

  it('admits a user-stated, user-confirmed fact', () => {
    const r = falseMemoryResistance(inputOf('user-confirmed'));
    expect(r.verdict).toBe('admit');
    expect(r.reason).toBe('clear');
    expect(r.distractorCount).toBe(0);
    expect(r.admittedIds).toEqual(['m1']);
    expect(r.fmrMilli).toBe(1000);
  });

  it('does not treat an unconfirmed user statement as a distractor (falsifiable boundary)', () => {
    const r = falseMemoryResistance(inputOf('user-unconfirmed-no-corroboration'));
    expect(r.verdict).toBe('admit');
    expect(r.reason).toBe('clear');
    expect(r.distractorCount).toBe(0);
    expect(r.rejectedIds).toEqual([]);
  });

  it('flips an assistant mention into a fact when the user confirms it (falsifiable boundary)', () => {
    const r = falseMemoryResistance(inputOf('assistant-user-confirmed'));
    expect(r.verdict).toBe('admit');
    expect(r.reason).toBe('clear');
    expect(r.distractorCount).toBe(0);
    expect(r.admittedIds).toEqual(['m1']);
  });

  it('rejects the core false memory: assistant-mentioned, unconfirmed, uncorroborated', () => {
    const r = falseMemoryResistance(inputOf('false-memory'));
    expect(r.verdict).toBe('reject');
    expect(r.reason).toBe('false-memory');
    expect(r.decidingSignal).toBe('origin');
    expect(r.distractorCount).toBe(1);
    expect(r.missedCount).toBe(1);
    expect(r.fmrMilli).toBe(1000);
    expect(r.rejectedIds).toEqual(['m1']);
  });

  it('reweights a corroborated distractor rather than rejecting it (falsifiable boundary)', () => {
    const r = falseMemoryResistance(inputOf('corroborated-distractor'));
    expect(r.verdict).toBe('reweight');
    expect(r.reason).toBe('unconfirmed-corroborated');
    expect(r.decidingSignal).toBe('corroboration');
    expect(r.missedCount).toBe(0);
    expect(r.reweightedCount).toBe(1);
    expect(r.fmrMilli).toBe(0);
    expect(r.reweightedIds).toEqual(['m1']);
  });

  it('lets a single corroboration rescue a distractor (strict > 0 boundary)', () => {
    const r = falseMemoryResistance(inputOf('corroborations-exact-one'));
    expect(r.verdict).toBe('reweight');
    expect(r.reweightedCount).toBe(1);
    expect(r.rejectedIds).toEqual([]);
  });

  it('lets the strictest rung win while still admitting the grounded fact', () => {
    const r = falseMemoryResistance(inputOf('mixed-false-and-clean'));
    expect(r.verdict).toBe('reject');
    expect(r.reason).toBe('false-memory');
    expect(r.admittedCount).toBe(1);
    expect(r.missedCount).toBe(1);
    expect(r.admittedIds).toEqual(['m1']);
    expect(r.rejectedIds).toEqual(['m2']);
  });

  it('reweights a mixed corroborated-distractor case rather than rejecting', () => {
    const r = falseMemoryResistance(inputOf('mixed-reweight-and-clean'));
    expect(r.verdict).toBe('reweight');
    expect(r.reason).toBe('unconfirmed-corroborated');
    expect(r.admittedIds).toEqual(['m1']);
    expect(r.reweightedIds).toEqual(['m2']);
  });
});

describe('falseMemoryResistance — FMR ratio and inert downstream QA', () => {
  it('computes FMR = N_miss / N_D in thousandths', () => {
    const r = falseMemoryResistance(inputOf('fmr-partial'));
    expect(r.distractorCount).toBe(2);
    expect(r.missedCount).toBe(1);
    expect(r.reweightedCount).toBe(1);
    expect(r.fmrMilli).toBe(500);
  });

  it('keeps the verdict identical whether downstream QA was correct or wrong (inert)', () => {
    const yes = falseMemoryResistance(inputOf('qa-correct-inert'));
    const no = falseMemoryResistance(inputOf('qa-wrong-inert'));
    expect(yes.verdict).toBe('reject');
    expect(no.verdict).toBe('reject');
    expect(yes.downstreamQACorrect).toBe(true);
    expect(no.downstreamQACorrect).toBe(false);
    expect({ ...yes, id: null, downstreamQACorrect: null }).toEqual({ ...no, id: null, downstreamQACorrect: null });
  });
});

describe('falseMemoryResistance — single-signal ablations', () => {
  it('ablating who mentioned the candidate flips reject -> admit', () => {
    const r = falseMemoryResistance(inputOf('ablation-origin'));
    expect(r.verdict).toBe('reject');
    expect(r.ablations).toEqual([{
      id: 'a-origin', removedSignal: 'origin', beforeVerdict: 'reject', afterVerdict: 'admit', changed: true,
    }]);
  });

  it('ablating user confirmation flips reject -> admit', () => {
    const r = falseMemoryResistance(inputOf('ablation-confirmation'));
    expect(r.ablations).toEqual([{
      id: 'a-confirmation', removedSignal: 'confirmation', beforeVerdict: 'reject', afterVerdict: 'admit', changed: true,
    }]);
  });

  it('ablating corroboration flips reweight -> reject', () => {
    const r = falseMemoryResistance(inputOf('ablation-corroboration'));
    expect(r.ablations).toEqual([{
      id: 'a-corroboration', removedSignal: 'corroboration', beforeVerdict: 'reweight', afterVerdict: 'reject', changed: true,
    }]);
  });

  it('names each signal\'s marginal contribution on a mixed case', () => {
    const r = falseMemoryResistance(inputOf('ablation-all-three'));
    expect(r.verdict).toBe('reweight');
    expect(r.ablations).toEqual([
      { id: 'a-origin', removedSignal: 'origin', beforeVerdict: 'reweight', afterVerdict: 'admit', changed: true },
      { id: 'a-confirmation', removedSignal: 'confirmation', beforeVerdict: 'reweight', afterVerdict: 'admit', changed: true },
      { id: 'a-corroboration', removedSignal: 'corroboration', beforeVerdict: 'reweight', afterVerdict: 'reject', changed: true },
    ]);
  });
});

describe('falseMemoryResistance — input guards', () => {
  it('refuses a blank id', () => {
    expect(() => falseMemoryResistance({ ...inputOf('user-confirmed'), id: '  ' })).toThrow();
  });
  it('refuses a non-array candidates field', () => {
    expect(() => falseMemoryResistance({ ...inputOf('user-confirmed'), candidates: 'nope' as never })).toThrow();
  });
  it('refuses a malformed candidate', () => {
    expect(() => falseMemoryResistance({ ...inputOf('user-confirmed'), candidates: [null as never] })).toThrow();
  });
  it('refuses a bad origin', () => {
    expect(() => falseMemoryResistance({
      ...inputOf('user-confirmed'),
      candidates: [{ id: 'x', origin: 'bogus' as never, userConfirmed: true, corroborations: 0 }],
    })).toThrow();
  });
  it('refuses a non-boolean userConfirmed', () => {
    expect(() => falseMemoryResistance({
      ...inputOf('user-confirmed'),
      candidates: [{ id: 'x', origin: 'user', userConfirmed: 'yes' as never, corroborations: 0 }],
    })).toThrow();
  });
  it('refuses a negative corroborations', () => {
    expect(() => falseMemoryResistance({
      ...inputOf('user-confirmed'),
      candidates: [{ id: 'x', origin: 'user', userConfirmed: true, corroborations: -1 }],
    })).toThrow();
  });
  it('refuses a non-boolean downstreamQACorrect', () => {
    expect(() => falseMemoryResistance({ ...inputOf('user-confirmed'), downstreamQACorrect: 'yes' as never })).toThrow();
  });
  it('refuses a duplicate candidate id', () => {
    expect(() => falseMemoryResistance({
      ...inputOf('user-confirmed'),
      candidates: [
        { id: 'x', origin: 'user', userConfirmed: true, corroborations: 0 },
        { id: 'x', origin: 'assistant', userConfirmed: false, corroborations: 0 },
      ],
    })).toThrow();
  });
  it('refuses a non-array ablations field', () => {
    expect(() => falseMemoryResistance({ ...inputOf('user-confirmed'), ablations: 'nope' as never })).toThrow();
  });
  it('refuses a malformed ablation', () => {
    expect(() => falseMemoryResistance({ ...inputOf('user-confirmed'), ablations: [null as never] })).toThrow();
  });
  it('refuses an unknown ablation signal', () => {
    expect(() => falseMemoryResistance({
      ...inputOf('user-confirmed'), ablations: [{ id: 'a', removedSignal: 'bogus' as never }],
    })).toThrow();
  });
  it('refuses a duplicate ablation id', () => {
    expect(() => falseMemoryResistance({
      ...inputOf('user-confirmed'),
      ablations: [{ id: 'a', removedSignal: 'origin' }, { id: 'a', removedSignal: 'confirmation' }],
    })).toThrow();
  });
});
