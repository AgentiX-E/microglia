/**
 * The 2x2 admission x recall interaction audit is deterministic arithmetic over a committed
 * fixture. These tests pin every branch: the four-cell grid invariant, main effects, the
 * super-additive interaction, min-max composite normalisation, overshoot / composite-mask
 * verdicts, residual-harm detection, field validation, byte-for-byte `check`, print lines,
 * and a smoke over the real fixture so the narrative cannot drift from the projection.
 */
import { describe, expect, it } from 'vitest';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import {
  ADMISSION_LEVELS,
  ADMISSION_RECALL_INTERACTION_METRIC,
  ADMISSION_RECALL_INTERACTION_SCHEMA,
  RECALL_LEVELS,
  buildAdmissionRecallInteraction,
  cellKey,
  checkAdmissionRecallInteraction,
  compositeMaskRegression,
  fixtureSha256,
  interactionContrast,
  mainEffect,
  metricValue,
  minMax,
  residualHarmCount,
  superAdditiveHarm,
  admissionRecallInteractionLines,
} from '../admission-recall-interaction';
import type {
  AdmissionRecallInteractionInput,
  CellInput,
  CellMetric,
  ConflictCase,
  InteractionCellReading,
} from '../admission-recall-interaction';

const here = path.dirname(fileURLToPath(import.meta.url));
const fixturePath = path.resolve(here, '../../../../../eval/fixtures/admission-recall-interaction.json');

function loadFixture(): AdmissionRecallInteractionInput {
  const bytes = readFileSync(fixturePath);
  const parsed = JSON.parse(bytes.toString('utf8'));
  return { ...parsed, source: { ...parsed.source, sha256: createHash('sha256').update(bytes).digest('hex') } };
}

function cell(admission: 'strict' | 'permissive', recall: 'gated' | 'immediate', solved: number, harm: number, costK: number, personalization: number): CellInput {
  return { admission, recall, solved, harm, costK, personalization, note: `${admission}-${recall}` };
}

describe('admission-recall-interaction pure helpers', () => {
  it('builds a stable cell key', () => {
    expect(cellKey({ admission: 'strict', recall: 'gated' } as CellInput)).toBe('strict:gated');
  });

  it('exposes the two-level factor grids', () => {
    expect([...ADMISSION_LEVELS]).toEqual(['strict', 'permissive']);
    expect([...RECALL_LEVELS]).toEqual(['gated', 'immediate']);
  });

  it('reads each of the four cell metrics', () => {
    const c = cell('strict', 'gated', 28, 2, 374, 0.72);
    expect(metricValue(c, 'solved' as CellMetric)).toBe(28);
    expect(metricValue(c, 'harm')).toBe(2);
    expect(metricValue(c, 'costK')).toBe(374);
    expect(metricValue(c, 'personalization')).toBe(0.72);
    expect(metricValue(c, 'solvedRate', 99)).toBeCloseTo(28 / 99, 4);
    // No taskCount falls back to a denominator of one, returning the raw solved count.
    expect(metricValue(c, 'solvedRate')).toBe(28);
  });

  it('computes a marginal mean over a filtered arm', () => {
    const cells = [
      cell('strict', 'gated', 30, 1, 300, 0.7),
      cell('strict', 'immediate', 20, 5, 400, 0.6),
    ];
    expect(mainEffect(cells, 'solved', 'admission', 'strict')).toBeCloseTo(25, 4);
  });

  it('computes the marginal mean for each level of a factor', () => {
    const cells = [
      cell('strict', 'gated', 30, 1, 300, 0.7),
      cell('strict', 'immediate', 30, 1, 300, 0.7),
      cell('permissive', 'gated', 20, 5, 400, 0.6),
      cell('permissive', 'immediate', 20, 5, 400, 0.6),
    ];
    expect(mainEffect(cells, 'solved', 'admission', 'strict')).toBeCloseTo(30, 4);
    expect(mainEffect(cells, 'solved', 'admission', 'permissive')).toBeCloseTo(20, 4);
  });

  it('computes the marginal harm mean for each recall level', () => {
    const cells = [
      cell('strict', 'gated', 30, 1, 300, 0.7),
      cell('permissive', 'gated', 20, 2, 400, 0.6),
      cell('strict', 'immediate', 30, 5, 300, 0.7),
      cell('permissive', 'immediate', 20, 6, 400, 0.6),
    ];
    expect(mainEffect(cells, 'harm', 'recall', 'gated')).toBeCloseTo(1.5, 4);
    expect(mainEffect(cells, 'harm', 'recall', 'immediate')).toBeCloseTo(5.5, 4);
  });

  it('computes the 2x2 interaction contrast on harm (super-additive signal)', () => {
    const cells = [
      cell('strict', 'gated', 30, 1, 300, 0.7),
      cell('strict', 'immediate', 30, 4, 300, 0.7),
      cell('permissive', 'gated', 20, 3, 400, 0.6),
      cell('permissive', 'immediate', 20, 10, 400, 0.6),
    ];
    // (perm:10-3=7) - (strict:4-1=3) = +4
    expect(interactionContrast(cells, 'harm')).toBeCloseTo(4, 4);
  });

  it('rejects a main effect over an empty factor level', () => {
    const cells = [cell('strict', 'gated', 30, 1, 300, 0.7)];
    expect(() => mainEffect(cells, 'solved', 'admission', 'permissive')).toThrow(/no cells for/);
  });

  it('rejects an interaction contrast over an incomplete grid', () => {
    const cells = [cell('strict', 'gated', 30, 1, 300, 0.7)];
    expect(() => interactionContrast(cells, 'harm')).toThrow(/missing cell/);
  });

  it('flags super-additive harm only above the margin', () => {
    expect(superAdditiveHarm(4, 0)).toBe(true);
    expect(superAdditiveHarm(0, 0)).toBe(false);
    expect(superAdditiveHarm(3, 5)).toBe(false);
  });

  it('min-max normalises inside a range', () => {
    expect(minMax(24, 20, 28)).toBeCloseTo(0.5, 4);
  });

  it('min-max returns zero for a degenerate range', () => {
    expect(minMax(5, 5, 5)).toBe(0);
  });

  it('counts residual harm cases from the conflict ledger', () => {
    const cases: ConflictCase[] = [
      { id: 'a', kind: 'scope', residual: true },
      { id: 'b', kind: 'exempt', residual: false },
      { id: 'c', kind: 'adjacent', residual: true },
    ];
    expect(residualHarmCount(cases)).toBe(2);
  });

  it('returns zero residual for an empty ledger', () => {
    expect(residualHarmCount([])).toBe(0);
  });

  it('computes the fixture sha256 digest helper', () => {
    expect(fixtureSha256(Buffer.from('abc', 'utf8'))).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
  });

  it('detects composite-mask regression when accuracy rises but personalization falls', () => {
    const cells = [
      cell('strict', 'gated', 28, 1, 300, 0.7),
      cell('strict', 'immediate', 27, 2, 300, 0.69),
      cell('permissive', 'gated', 20, 5, 400, 0.8),
      cell('permissive', 'immediate', 19, 6, 400, 0.81),
    ];
    expect(compositeMaskRegression(cells, { solved: 0.5, personalization: 0.5 }, 99)).toBe(true);
  });

  it('skips recall arms that are missing a factor cell', () => {
    const cells = [cell('strict', 'gated', 28, 1, 300, 0.7)];
    expect(compositeMaskRegression(cells, { solved: 0.5, personalization: 0.5 }, 99)).toBe(false);
  });

  it('does not flag composite-mask when strict improves both dimensions', () => {
    const cells = [
      cell('strict', 'gated', 28, 1, 300, 0.9),
      cell('strict', 'immediate', 27, 2, 300, 0.9),
      cell('permissive', 'gated', 20, 5, 400, 0.8),
      cell('permissive', 'immediate', 19, 6, 400, 0.8),
    ];
    expect(compositeMaskRegression(cells, { solved: 0.5, personalization: 0.5 }, 99)).toBe(false);
  });
});

describe('admission-recall-interaction validation', () => {
  it('rejects a schema mismatch', () => {
    const inp = loadFixture();
    (inp as { schema: string }).schema = 'microglia.admission-recall-interaction/9';
    expect(() => buildAdmissionRecallInteraction(inp)).toThrow(/schema mismatch/);
  });

  it('rejects an empty source path', () => {
    const inp = loadFixture();
    inp.source = { ...inp.source, path: '' };
    expect(() => buildAdmissionRecallInteraction(inp)).toThrow(/non-empty string/);
  });

  it('rejects a non-hex source sha256', () => {
    const inp = loadFixture();
    inp.source = { ...inp.source, sha256: 'zz' };
    expect(() => buildAdmissionRecallInteraction(inp)).toThrow(/sha256 hex digest/);
  });

  it('rejects a non-positive task count', () => {
    const inp = loadFixture();
    inp.taskCount = 0;
    expect(() => buildAdmissionRecallInteraction(inp)).toThrow(/taskCount must be positive/);
  });

  it('rejects a non-integer task count', () => {
    const inp = loadFixture();
    inp.taskCount = 9.5;
    expect(() => buildAdmissionRecallInteraction(inp)).toThrow(/taskCount must be an integer/);
  });

  it('rejects a cell grid that is not exactly four cells', () => {
    const inp = loadFixture();
    inp.cells = inp.cells.slice(0, 3);
    expect(() => buildAdmissionRecallInteraction(inp)).toThrow(/exactly four cells/);
  });

  it('rejects a duplicate cell factor combination', () => {
    const inp = loadFixture();
    inp.cells = [cell('strict', 'gated', 1, 1, 1, 0.5), cell('strict', 'gated', 1, 1, 1, 0.5), cell('permissive', 'gated', 1, 1, 1, 0.5), cell('permissive', 'immediate', 1, 1, 1, 0.5)];
    expect(() => buildAdmissionRecallInteraction(inp)).toThrow(/duplicate cell/);
  });

  it('rejects a cell with a factor outside its grid', () => {
    const inp = loadFixture();
    inp.cells[0] = { ...inp.cells[0], admission: 'bogus' as 'strict' };
    expect(() => buildAdmissionRecallInteraction(inp)).toThrow(/unknown admission level/);
  });

  it('rejects a cell with a recall outside its grid', () => {
    const inp = loadFixture();
    inp.cells[0] = { ...inp.cells[0], recall: 'bogus' as 'gated' };
    expect(() => buildAdmissionRecallInteraction(inp)).toThrow(/unknown recall level/);
  });

  it('rejects a cell with negative solved count', () => {
    const inp = loadFixture();
    inp.cells[0] = { ...inp.cells[0], solved: -1 };
    expect(() => buildAdmissionRecallInteraction(inp)).toThrow(/solved must be non-negative/);
  });

  it('rejects a cell whose solved count exceeds task count', () => {
    const inp = loadFixture();
    inp.cells[0] = { ...inp.cells[0], solved: 1000 };
    expect(() => buildAdmissionRecallInteraction(inp)).toThrow(/solved cannot exceed taskCount/);
  });

  it('rejects a cell with negative harm count', () => {
    const inp = loadFixture();
    inp.cells[0] = { ...inp.cells[0], harm: -1 };
    expect(() => buildAdmissionRecallInteraction(inp)).toThrow(/harm must be non-negative/);
  });

  it('rejects a cell with non-positive cost', () => {
    const inp = loadFixture();
    inp.cells[0] = { ...inp.cells[0], costK: 0 };
    expect(() => buildAdmissionRecallInteraction(inp)).toThrow(/costK must be positive/);
  });

  it('rejects a non-finite cell cost', () => {
    const inp = loadFixture();
    inp.cells[0] = { ...inp.cells[0], costK: Number.POSITIVE_INFINITY };
    expect(() => buildAdmissionRecallInteraction(inp)).toThrow(/must be a finite number/);
  });

  it('rejects a cell with personalization outside [0,1]', () => {
    const inp = loadFixture();
    inp.cells[0] = { ...inp.cells[0], personalization: 1.5 };
    expect(() => buildAdmissionRecallInteraction(inp)).toThrow(/personalization must be in \[0,1\]/);
  });

  it('rejects a cell with an empty note', () => {
    const inp = loadFixture();
    inp.cells[0] = { ...inp.cells[0], note: '' };
    expect(() => buildAdmissionRecallInteraction(inp)).toThrow(/note must be a non-empty string/);
  });

  it('rejects composite weights that do not sum to one', () => {
    const inp = loadFixture();
    inp.compositeWeights = { solved: 0.5, personalization: 0.4 };
    expect(() => buildAdmissionRecallInteraction(inp)).toThrow(/weights must sum to one/);
  });

  it('rejects a negative composite weight', () => {
    const inp = loadFixture();
    inp.compositeWeights = { solved: -0.5, personalization: 1.5 };
    expect(() => buildAdmissionRecallInteraction(inp)).toThrow(/weight .* must be non-negative/);
  });

  it('rejects a conflict case with a non-boolean residual flag', () => {
    const inp = loadFixture();
    inp.conflictCases[0] = { ...inp.conflictCases[0], residual: 'yes' as unknown as boolean };
    expect(() => buildAdmissionRecallInteraction(inp)).toThrow(/residual must be boolean/);
  });

  it('rejects an empty conflict case id', () => {
    const inp = loadFixture();
    inp.conflictCases[0] = { ...inp.conflictCases[0], id: '' };
    expect(() => buildAdmissionRecallInteraction(inp)).toThrow(/conflict case id must be a non-empty string/);
  });
});

describe('admission-recall-interaction build verdicts', () => {
  it('builds a record with all four cells and the full grid', () => {
    const rec = buildAdmissionRecallInteraction(loadFixture());
    expect(rec.cells).toHaveLength(4);
    expect(new Set(rec.cells.map((c) => c.key))).toEqual(new Set(['strict:gated', 'strict:immediate', 'permissive:gated', 'permissive:immediate']));
    expect(rec.metric).toBe(ADMISSION_RECALL_INTERACTION_METRIC);
  });

  it('computes the four comprehensible main effects from the fixture', () => {
    const rec = buildAdmissionRecallInteraction(loadFixture());
    // admission solved: strict (28+27)/2=27.5 minus permissive (24+21)/2=22.5 = +5
    expect(rec.effects.admissionSolved).toBeCloseTo(5, 4);
    // recall harm: gated (2+5)/2=3.5 minus immediate (5+12)/2=8.5 = -5
    expect(rec.effects.recallHarm).toBeCloseTo(-5, 4);
  });

  it('computes the harm interaction contrast from the fixture', () => {
    const rec = buildAdmissionRecallInteraction(loadFixture());
    // (permissive 12-5=7) - (strict 5-2=3) = +4
    expect(rec.effects.harmInteraction).toBeCloseTo(4, 4);
  });

  it('asserts the three falsifiable verdicts on the committed fixture', () => {
    const rec = buildAdmissionRecallInteraction(loadFixture());
    expect(rec.verdict.admissionDominant).toBe(true);
    expect(rec.verdict.interactionSuperadditive).toBe(true);
    expect(rec.verdict.compositeMasksRegression).toBe(true);
    expect(rec.verdict.replicationVerified).toBe(true);
  });

  it('reports residual harm as an honest boundary and keeps it out of replication', () => {
    const rec = buildAdmissionRecallInteraction(loadFixture());
    expect(rec.residual.residualCount).toBe(3);
    expect(rec.residual.gatingResidualHarm).toBe(true);
    expect(rec.verdict.replicationVerified).toBe(true);
  });

  it('flips admissionDominant off when the recall effect overtakes the admission effect', () => {
    const inp = loadFixture();
    inp.cells = [
      cell('strict', 'gated', 30, 1, 300, 0.7),
      cell('strict', 'immediate', 10, 5, 300, 0.7),
      cell('permissive', 'gated', 30, 1, 400, 0.6),
      cell('permissive', 'immediate', 10, 5, 400, 0.6),
    ];
    const rec = buildAdmissionRecallInteraction(inp);
    expect(rec.verdict.admissionDominant).toBe(false);
    expect(rec.verdict.replicationVerified).toBe(false);
  });

  it('flips interactionSuperadditive off when harm is perfectly additive', () => {
    const inp = loadFixture();
    inp.cells = [
      cell('strict', 'gated', 28, 2, 374, 0.72),
      cell('strict', 'immediate', 27, 5, 452, 0.7),
      cell('permissive', 'gated', 24, 8, 441, 0.74),
      cell('permissive', 'immediate', 21, 11, 470, 0.76),
    ];
    const rec = buildAdmissionRecallInteraction(inp);
    // (11-8) - (5-2) = 0
    expect(rec.effects.harmInteraction).toBeCloseTo(0, 4);
    expect(rec.verdict.interactionSuperadditive).toBe(false);
  });

  it('reports honest comparable / not-comparable dimensions', () => {
    const rec = buildAdmissionRecallInteraction(loadFixture());
    expect(rec.dimensions.filter((d) => d.status === 'comparable').length).toBeGreaterThan(0);
    expect(rec.dimensions.filter((d) => d.status === 'not-comparable').length).toBeGreaterThan(0);
  });

  it('ranks the double-gate cell best on solved count', () => {
    const rec = buildAdmissionRecallInteraction(loadFixture());
    const best = [...rec.cells].sort((a, b) => b.solved - a.solved)[0];
    expect(best?.key).toBe('strict:gated');
  });
});

describe('admission-recall-interaction check and lines', () => {
  it('recomputes the committed record to itself', () => {
    const rec = buildAdmissionRecallInteraction(loadFixture());
    expect(() => checkAdmissionRecallInteraction(rec, loadFixture())).not.toThrow();
  });

  it('rejects a drifted record', () => {
    const inp = loadFixture();
    const rec = buildAdmissionRecallInteraction(inp);
    const drifted: typeof rec = { ...rec, verdict: { ...rec.verdict, replicationVerified: false } };
    expect(() => checkAdmissionRecallInteraction(drifted, inp)).toThrow(/drifted from inputs/);
  });

  it('rejects a record whose schema does not match the input', () => {
    const inp = loadFixture();
    const rec = buildAdmissionRecallInteraction(inp);
    expect(() => checkAdmissionRecallInteraction({ ...rec, schema: 'other/1' }, inp)).toThrow(/schema mismatch/);
  });

  it('rejects a record whose source hash does not match the input', () => {
    const inp = loadFixture();
    const rec = buildAdmissionRecallInteraction(inp);
    expect(() => checkAdmissionRecallInteraction({ ...rec, source: { ...rec.source, sha256: 'a'.repeat(64) } }, inp)).toThrow(/source sha256 mismatch/);
  });

  it('rejects a record with a non-hex source hash even when input matches', () => {
    const inp = loadFixture();
    const rec = buildAdmissionRecallInteraction(inp);
    const badHash = 'not-a-hash';
    const forgedInput = { ...inp, source: { ...inp.source, sha256: badHash } };
    const forgedRecord = { ...rec, source: { ...rec.source, sha256: badHash } };
    expect(() => checkAdmissionRecallInteraction(forgedRecord, forgedInput)).toThrow(/sha256 hex digest/);
  });

  it('prints the metric, effects, verdicts and all four cells', () => {
    const rec = buildAdmissionRecallInteraction(loadFixture());
    const lines = admissionRecallInteractionLines(rec);
    const joined = lines.join('\n');
    expect(joined).toContain(`metric: ${ADMISSION_RECALL_INTERACTION_METRIC}`);
    expect(joined).toContain('admission dominant: true');
    expect(joined).toContain('interaction superadditive: true');
    expect(joined).toContain('composite masks regression: true');
    expect(joined).toContain('strict:gated');
    expect(joined).toContain('permissive:immediate');
    expect(joined).toContain('gating residual harm: true');
  });

  it('smokes the real fixture through the full pipeline', () => {
    const inp = loadFixture();
    const rec = buildAdmissionRecallInteraction(inp);
    expect(rec.schema).toBe(ADMISSION_RECALL_INTERACTION_SCHEMA);
    expect(() => checkAdmissionRecallInteraction(rec, inp)).not.toThrow();
    expect(rec.effects.harmInteraction).toBeGreaterThan(0);
  });
});
