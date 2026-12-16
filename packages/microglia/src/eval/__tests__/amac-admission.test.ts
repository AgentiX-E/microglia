/**
 * A-MAC five-factor memory admission is deterministic arithmetic over a committed fixture.
 * These tests pin every branch: validation of each field, ROUGE-L, recency decay, type-prior
 * lookup, novelty, linear scoring, thresholding, conflict merge, precision/recall/F1, the
 * leave-one-out and single-factor ablations, the Type-Prior-dominance verdict, byte-for-byte
 * `check`, print lines, and a smoke over the real fixture so the narrative cannot drift.
 */
import { describe, expect, it } from 'vitest';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import {
  AMAC_ADMISSION_METRIC,
  AMAC_ADMISSION_SCHEMA,
  FACTORS,
  TYPE_PRIOR,
  amacAdmissionLines,
  buildAmacAdmission,
  checkAmacAdmission,
  evaluateAdmission,
  extractFactors,
  fixtureSha256,
  noveltyScore,
  recencyScore,
  rougeL,
  scoreCandidate,
  typePriorFromKind,
  type AmacAdmissionInput,
  type CandidateInput,
  type FactorName,
  type Weights,
} from '../amac-admission.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(HERE, '../../../../../');
const FIXTURE = path.join(REPO_ROOT, 'eval/fixtures/amac-admission.json');

const W: Weights = { utility: 0.2, confidence: 0.15, novelty: 0.1, recency: 0.1, typePrior: 0.45 };

function cand(over: Partial<CandidateInput> & { id: string }): CandidateInput {
  return {
    id: over.id,
    text: over.text ?? 'the user prefers dark mode in the editor',
    utility: over.utility ?? 0.5,
    alignment: over.alignment ?? 0.5,
    storedSimilarity: over.storedSimilarity ?? 0.2,
    age: over.age ?? 5,
    kind: over.kind ?? 'fact',
    label: over.label ?? 'reject',
  };
}

function baseInput(): AmacAdmissionInput {
  return {
    schema: AMAC_ADMISSION_SCHEMA,
    source: { path: 'eval/fixtures/amac-admission.json', sha256: 'f'.repeat(64) },
    weights: { ...W },
    theta: 0.5,
    halfLifeDays: 30,
    conflictThreshold: 0.85,
    candidates: [],
    conflictCandidates: [],
  };
}

describe('rougeL', () => {
  it('is 1 for identical token sets', () => {
    expect(rougeL('a b c', 'a b c')).toBe(1);
  });
  it('is 0 for disjoint token sets', () => {
    expect(rougeL('a b c', 'x y z')).toBe(0);
  });
  it('uses LCS and rounds to four decimals', () => {
    // LCS of ['a','b','c','d'] and ['a','x','c','d'] is 3 => F1 = 2*3/(4+4) = 0.75
    expect(rougeL('a b c d', 'a x c d')).toBe(0.75);
  });
  it('is case-insensitive and whitespace-tolerant', () => {
    expect(rougeL('  The USER  prefers ', 'the user prefers')).toBe(1);
  });
  it('is 0 when either side is empty', () => {
    expect(rougeL('', 'a b')).toBe(0);
    expect(rougeL('a b', '')).toBe(0);
  });
});

describe('deterministic feature functions', () => {
  it('recency decays with half-life and is 1 at age 0', () => {
    expect(recencyScore(0, 30)).toBe(1);
    expect(recencyScore(30, 30)).toBe(0.5);
    expect(recencyScore(60, 30)).toBe(0.25);
  });
  it('recency rejects non-finite or negative inputs', () => {
    expect(() => recencyScore(-1, 30)).toThrow();
    expect(() => recencyScore(5, 0)).toThrow();
    expect(() => recencyScore(Number.NaN, 30)).toThrow();
  });
  it('novelty is the complement of stored similarity and is clamped', () => {
    expect(noveltyScore(0.2)).toBe(0.8);
    expect(noveltyScore(0)).toBe(1);
    expect(noveltyScore(1)).toBe(0);
  });
  it('novelty refuses out-of-range similarity', () => {
    expect(() => noveltyScore(-0.1)).toThrow();
    expect(() => noveltyScore(1.1)).toThrow();
  });
  it('type prior reads the table, unknown kinds fall to transient floor', () => {
    expect(typePriorFromKind('preference')).toBe(TYPE_PRIOR.preference);
    expect(typePriorFromKind('identity')).toBe(TYPE_PRIOR.identity);
    expect(typePriorFromKind('emotion')).toBe(TYPE_PRIOR.emotion);
    expect(typePriorFromKind('no-such-kind')).toBe(TYPE_PRIOR.transient);
  });
  it('extractFactors returns all five factors in [0,1]', () => {
    const f = extractFactors(cand({ id: 'x', utility: 0.7, alignment: 0.6, storedSimilarity: 0.25, age: 10, kind: 'preference' }), 30);
    expect(Object.keys(f).sort()).toEqual([...FACTORS].sort());
    expect(f.typePrior).toBe(TYPE_PRIOR.preference);
    expect(f.novelty).toBe(0.75);
    expect(f.recency).toBeLessThan(1);
    for (const k of FACTORS) expect(f[k]).toBeGreaterThanOrEqual(0);
  });
});

describe('validation', () => {
  it('rejects weights that do not sum to one', () => {
    const inp = baseInput();
    inp.weights = { ...W, utility: 0.9 };
    expect(() => buildAmacAdmission(inp)).toThrow(/weight/i);
  });
  it('rejects negative weights', () => {
    const inp = baseInput();
    inp.weights = { ...W, utility: -0.05, typePrior: 0.5 };
    expect(() => buildAmacAdmission(inp)).toThrow(/weight/i);
  });
  it('rejects theta and thresholds outside (0,1)', () => {
    const a = baseInput(); a.theta = 1.1;
    expect(() => buildAmacAdmission(a)).toThrow(/theta/i);
    const b = baseInput(); b.conflictThreshold = -0.1;
    expect(() => buildAmacAdmission(b)).toThrow(/conflict/i);
  });
  it('rejects duplicate candidate ids', () => {
    const inp = baseInput();
    inp.candidates = [cand({ id: 'dup' }), cand({ id: 'dup' })];
    expect(() => buildAmacAdmission(inp)).toThrow(/duplicate/i);
  });
  it('rejects an out-of-range factor and an unknown label', () => {
    const a = baseInput(); a.candidates = [cand({ id: 'x', utility: 2 })];
    expect(() => buildAmacAdmission(a)).toThrow();
    const b = baseInput(); b.candidates = [cand({ id: 'x', label: 'maybe' as never })];
    expect(() => buildAmacAdmission(b)).toThrow(/label/i);
  });
  it('requires the declared schema', () => {
    const inp = baseInput(); inp.schema = 'wrong';
    expect(() => buildAmacAdmission(inp)).toThrow(/schema/i);
  });
  it('rejects a non-positive half-life', () => {
    const inp = baseInput(); inp.halfLifeDays = 0;
    expect(() => buildAmacAdmission(inp)).toThrow(/half-life/i);
  });
});

describe('scoring and evaluation', () => {
  it('scoreCandidate is the weighted sum', () => {
    const factors = { utility: 1, confidence: 0, novelty: 0, recency: 0, typePrior: 0 };
    expect(scoreCandidate(factors, W)).toBe(0.2);
  });
  it('evaluateAdmission computes precision, recall and F1', () => {
    const m = evaluateAdmission([
      { id: 'a', pred: 'admit', label: 'admit' },
      { id: 'b', pred: 'admit', label: 'reject' },
      { id: 'c', pred: 'reject', label: 'admit' },
      { id: 'd', pred: 'reject', label: 'reject' },
    ]);
    expect(m.tp).toBe(1); expect(m.fp).toBe(1); expect(m.fn).toBe(1); expect(m.tn).toBe(1);
    expect(m.precision).toBe(0.5); expect(m.recall).toBe(0.5); expect(m.f1).toBe(0.5);
  });
  it('evaluateAdmission is 0-safe for an empty prediction set', () => {
    const m = evaluateAdmission([]);
    expect(m.f1).toBe(0);
    expect(m.precision).toBe(0);
  });
});

describe('conflict merge', () => {
  it('drops the lower-scoring of two near-duplicate candidates', () => {
    const inp = baseInput();
    inp.conflictCandidates = [
      cand({ id: 'keep', text: 'the user prefers dark mode in the editor', utility: 0.9, alignment: 0.8, storedSimilarity: 0.1, age: 1, kind: 'preference' }),
      cand({ id: 'merge', text: 'the user prefers dark mode in the editor theme', utility: 0.3, alignment: 0.4, storedSimilarity: 0.7, age: 90, kind: 'trivia' }),
    ];
    const rec = buildAmacAdmission(inp);
    expect(rec.conflict.retained).toContain('keep');
    expect(rec.conflict.merged).toContain('merge');
    expect(rec.conflict.pairs.length).toBe(1);
    expect(rec.conflict.pairs[0]!.jaccard).toBeGreaterThan(0.85);
  });
  it('retains both candidates when their texts are dissimilar', () => {
    const inp = baseInput();
    inp.conflictCandidates = [
      cand({ id: 'a', text: 'the user likes tea' }),
      cand({ id: 'b', text: 'deploy uses blue green rollout' }),
    ];
    const rec = buildAmacAdmission(inp);
    expect(rec.conflict.pairs.length).toBe(0);
    expect(rec.conflict.retained.sort()).toEqual(['a', 'b']);
  });
});

describe('ablation and dominance', () => {
  const fixture = JSON.parse(readFileSync(FIXTURE, 'utf8')) as AmacAdmissionInput;

  it('full five-factor admission separates the fixture', () => {
    const rec = buildAmacAdmission(fixture);
    expect(rec.ablation.full.f1).toBe(1);
    expect(rec.census.candidates).toBe(fixture.candidates.length);
  });

  it('removing Type Prior causes the largest F1 drop', () => {
    const rec = buildAmacAdmission(fixture);
    const drops = rec.ablation.leaveOneOut;
    expect(drops.typePrior.f1).toBeLessThan(rec.ablation.full.f1);
    for (const k of FACTORS) {
      if (k === 'typePrior') continue;
      expect(drops[k].f1).toBeGreaterThanOrEqual(drops.typePrior.f1);
    }
    expect(rec.ablation.dominantFactor).toBe('typePrior');
    expect(rec.ablation.dominanceVerified).toBe(true);
  });

  it('Type Prior alone outclassifies every other single factor', () => {
    const rec = buildAmacAdmission(fixture);
    for (const k of FACTORS) {
      if (k === 'typePrior') continue;
      expect(rec.ablation.singleFactor.typePrior.f1).toBeGreaterThanOrEqual(rec.ablation.singleFactor[k].f1);
    }
  });

  it('emits every leave-one-out and single-factor row', () => {
    const rec = buildAmacAdmission(fixture);
    expect(Object.keys(rec.ablation.leaveOneOut).sort()).toEqual([...FACTORS].sort());
    expect(Object.keys(rec.ablation.singleFactor).sort()).toEqual([...FACTORS].sort());
  });
});

describe('record integrity and printing', () => {
  it('check rebuilds the record byte-for-byte and refuses a wrong source hash', () => {
    const fixture = JSON.parse(readFileSync(FIXTURE, 'utf8')) as AmacAdmissionInput;
    // Pin the committed sha256 into the input exactly as the CLI does.
    const bytes = readFileSync(FIXTURE);
    const input: AmacAdmissionInput = {
      ...fixture,
      source: { path: 'eval/fixtures/amac-admission.json', sha256: createHash('sha256').update(bytes).digest('hex') },
    };
    const rec = buildAmacAdmission(input);
    expect(() => checkAmacAdmission(rec, input)).not.toThrow();
    const tampered = { ...input, source: { ...input.source, sha256: '0'.repeat(64) } };
    expect(() => checkAmacAdmission(rec, tampered)).toThrow(/sha256/i);
  });

  it('check refuses a record whose ablation drifted', () => {
    const fixture = JSON.parse(readFileSync(FIXTURE, 'utf8')) as AmacAdmissionInput;
    const rec = buildAmacAdmission(fixture);
    const drifted = structuredClone(rec);
    drifted.ablation.full.f1 = 0.42;
    expect(() => checkAmacAdmission(drifted, fixture)).toThrow();
  });

  it('check refuses a schema mismatch', () => {
    const fixture = JSON.parse(readFileSync(FIXTURE, 'utf8')) as AmacAdmissionInput;
    const rec = buildAmacAdmission(fixture);
    expect(() => checkAmacAdmission(rec, { ...fixture, schema: 'other' })).toThrow(/schema/i);
  });

  it('prints metric, census, dominance and comparability dimensions', () => {
    const fixture = JSON.parse(readFileSync(FIXTURE, 'utf8')) as AmacAdmissionInput;
    const lines = amacAdmissionLines(buildAmacAdmission(fixture));
    expect(lines.join('\n')).toContain(AMAC_ADMISSION_METRIC);
    expect(lines.join('\n')).toContain('dominant');
    expect(lines.some((l) => l.includes('comparable'))).toBe(true);
  });

  it('uses the versioned schema constant', () => {
    expect(AMAC_ADMISSION_SCHEMA).toBe('microglia.amac-admission/1');
  });
});

describe('committed artefact smoke', () => {
  it('the published record validates against the fixture', () => {
    const artifactPath = path.join(REPO_ROOT, 'eval/results/poc-amac-admission-r330.json');
    const stored = JSON.parse(readFileSync(artifactPath, 'utf8'));
    const fixture = JSON.parse(readFileSync(FIXTURE, 'utf8')) as AmacAdmissionInput;
    const bytes = readFileSync(FIXTURE);
    const input: AmacAdmissionInput = {
      ...fixture,
      source: { path: 'eval/fixtures/amac-admission.json', sha256: createHash('sha256').update(bytes).digest('hex') },
    };
    expect(stored.schema).toBe(AMAC_ADMISSION_SCHEMA);
    expect(() => checkAmacAdmission(stored, input)).not.toThrow();
    expect(stored.ablation.dominantFactor).toBe('typePrior');
  });
});

describe('replication boundaries (coverage)', () => {
  it('computes the fixture sha256 digest helper', () => {
    const hex = fixtureSha256(Buffer.from('abc', 'utf8'));
    expect(hex).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
  });

  it('rejects an empty source path through nonEmpty', () => {
    const inp = baseInput();
    inp.source = { ...inp.source, path: '' };
    expect(() => buildAmacAdmission(inp)).toThrow(/non-empty string/);
  });

  it('refuses a leave-one-out that would remove the only weighted factor', () => {
    const inp = baseInput();
    inp.weights = { utility: 1, confidence: 0, novelty: 0, recency: 0, typePrior: 0 } as unknown as Weights;
    expect(() => buildAmacAdmission(inp)).toThrow(/no weight/);
  });

  it('jaccard returns 0 when both texts have no tokens', () => {
    const inp = baseInput();
    inp.conflictCandidates = [
      cand({ id: 'w1', text: '   ' }),
      cand({ id: 'w2', text: '   ' }),
    ];
    const rec = buildAmacAdmission(inp);
    expect(rec.conflict.pairs.length).toBe(0);
  });

  it('merges lower-scoring candidate when the second outranks the first', () => {
    const inp = baseInput();
    inp.conflictCandidates = [
      cand({ id: 'low', text: 'alpha beta gamma', utility: 0.1 }),
      cand({ id: 'high', text: 'alpha beta gamma', utility: 0.9 }),
    ];
    const rec = buildAmacAdmission(inp);
    expect(rec.conflict.retained).toContain('high');
    expect(rec.conflict.merged).toContain('low');
  });

  it('skips a conflict pair whose candidate was already merged', () => {
    const inp = baseInput();
    inp.conflictCandidates = [
      cand({ id: 'a', text: 'same same same', utility: 0.9 }),
      cand({ id: 'b', text: 'same same same', utility: 0.5 }),
      cand({ id: 'c', text: 'same same same', utility: 0.1 }),
    ];
    const rec = buildAmacAdmission(inp);
    expect(rec.conflict.retained.length).toBe(1);
    expect(rec.conflict.merged.length).toBe(2);
    expect(rec.conflict.pairs.length).toBe(2);
  });

  it('check refuses a source hash that is not a hex digest', () => {
    const inp = baseInput();
    inp.source = { ...inp.source, sha256: 'z'.repeat(64) };
    const rec = buildAmacAdmission(inp);
    expect(() => checkAmacAdmission(rec, inp)).toThrow(/sha256 hex digest/);
  });
});
