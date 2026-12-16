import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  CAUSAL_MEMORY_SELECTION_SCHEMA,
  round4,
  sha256Hex,
  causalGain,
  instability,
  isSelected,
  buildCausalMemorySelection,
  checkCausalMemorySelection,
  causalMemorySelectionLines,
  type CausalMemorySelectionInput,
  type CausalMemorySelectionRecord,
} from '../causal-memory-selection.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const fixturePath = path.resolve(here, '../../../../../eval/fixtures/causal-memory-selection.json');

function loadFixture(): CausalMemorySelectionInput {
  const bytes = readFileSync(fixturePath);
  const parsed = JSON.parse(bytes.toString('utf8')) as Omit<CausalMemorySelectionInput, 'source'>;
  return { ...parsed, source: { path: 'eval/fixtures/causal-memory-selection.json', sha256: createHash('sha256').update(bytes).digest('hex') } };
}

function clone(input: CausalMemorySelectionInput): CausalMemorySelectionInput {
  return JSON.parse(JSON.stringify(input)) as CausalMemorySelectionInput;
}

// ---- pure math -------------------------------------------------------------

describe('round4', () => {
  it('rounds to four decimal places', () => {
    expect(round4(0.123456)).toBe(0.1235);
    expect(round4(-0.12346)).toBe(-0.1235);
  });
});

describe('sha256Hex', () => {
  it('matches node crypto byte for byte', () => {
    expect(sha256Hex(Buffer.from('abc'))).toBe(createHash('sha256').update(Buffer.from('abc')).digest('hex'));
  });
});

describe('causalGain', () => {
  it('is doMemory minus doNone', () => {
    expect(causalGain(0.4, 0.85)).toBeCloseTo(0.45, 10);
    expect(causalGain(0.4, 0.22)).toBeCloseTo(-0.18, 10);
  });
  it('rejects non-unit scores', () => {
    expect(() => causalGain(-0.1, 0.5)).toThrow(RangeError);
    expect(() => causalGain(0.5, 1.1)).toThrow(RangeError);
  });
});

describe('instability', () => {
  it('is the absolute perturbation delta', () => {
    expect(instability(0.85, 0.83)).toBeCloseTo(0.02, 10);
    expect(instability(0.3, 0.38)).toBeCloseTo(0.08, 10);
  });
  it('rejects non-unit scores', () => {
    expect(() => instability(2, 0.5)).toThrow(RangeError);
    expect(() => instability(0.5, -1)).toThrow(RangeError);
  });
});

describe('isSelected', () => {
  it('requires gain at least tauGain and instability at most tauInstability', () => {
    expect(isSelected(0.3, 0.05, 0.2, 0.1)).toBe(true);
    expect(isSelected(0.2, 0.1, 0.2, 0.1)).toBe(true); // boundaries inclusive
    expect(isSelected(0.19, 0.05, 0.2, 0.1)).toBe(false); // low gain
    expect(isSelected(0.3, 0.11, 0.2, 0.1)).toBe(false); // high instability
  });
  it('rejects non-finite inputs', () => {
    expect(() => isSelected(NaN, 0.05, 0.2, 0.1)).toThrow(RangeError);
    expect(() => isSelected(0.3, Infinity, 0.2, 0.1)).toThrow(RangeError);
    expect(() => isSelected(0.3, 0.05, NaN, 0.1)).toThrow(RangeError);
    expect(() => isSelected(0.3, 0.05, 0.2, NaN)).toThrow(RangeError);
  });
});

// ---- fixture-derived record ------------------------------------------------

describe('buildCausalMemorySelection', () => {
  const input = loadFixture();
  const record = buildCausalMemorySelection(input);

  it('stamps the schema, metric and source', () => {
    expect(record.schema).toBe(CAUSAL_MEMORY_SELECTION_SCHEMA);
    expect(record.metric).toBe('causal-memory-selection@cmi@fixture@1');
    expect(record.source.sha256).toBe(input.source.sha256);
  });

  it('derives per-memory counterfactual readings from scores alone', () => {
    const byId = (id: string) => record.memories.find((m) => m.id === id)!;
    expect(byId('u1').causalGain).toBeCloseTo(0.45, 4);
    expect(byId('u1').instability).toBeCloseTo(0.02, 4);
    expect(byId('u1').selected).toBe(true);
    expect(byId('h1').causalGain).toBeCloseTo(-0.18, 4);
    expect(byId('h1').selected).toBe(false);
    expect(byId('i1').causalGain).toBeCloseTo(0.01, 4);
    expect(byId('i1').selected).toBe(false);
  });

  it('reproduces the semantic trap and the causal filter', () => {
    expect(record.totals.semanticTopK).toEqual(['h1', 'h2', 'i1']);
    expect(record.totals.causalTopK).toEqual(['u1', 'u2', 'u3']);
    expect(record.totals.semanticHarmfulInTopK).toBe(2);
    expect(record.totals.causalHarmfulInTopK).toBe(0);
    expect(record.totals.semanticUsefulInTopK).toBe(0);
    expect(record.totals.causalUsefulInTopK).toBe(3);
    expect(record.totals.selectedCount).toBe(3);
  });

  it('grades all six named verdicts and the composite', () => {
    const v = record.verdict;
    expect(v.usefulAllSelected).toBe(true);
    expect(v.harmfulAllSuppressed).toBe(true);
    expect(v.irrelevantAllSuppressed).toBe(true);
    expect(v.semanticAdmitsHarm).toBe(true);
    expect(v.causalExcludesHarm).toBe(true);
    expect(v.causalAdvantage).toBe(true);
    expect(v.replicationVerified).toBe(true);
  });

  it('breaks score ties by id for deterministic rankings', () => {
    const tie = clone(input);
    tie.config.topK = 2;
    tie.memories = tie.memories.map((m) => ({ ...m, semanticScore: 0.5, causalGain: 0 } as never));
    // With all semantic scores equal, top-K must be the two lexicographically smallest ids.
    const r = buildCausalMemorySelection(tie);
    expect(r.totals.semanticTopK).toEqual([...r.totals.semanticTopK].sort());
    expect(r.totals.semanticTopK[0]!.localeCompare(r.totals.semanticTopK[1]!)).toBeLessThan(0);
  });

  // ---- falsifiability: a degraded fixture must not verify -------------------

  it('fails usefulAllSelected when a useful memory loses its gain', () => {
    const bad = clone(input);
    bad.memories = bad.memories.map((m) => m.id === 'u3' ? { ...m, doMemory: 0.5 } : m);
    expect(buildCausalMemorySelection(bad).verdict.usefulAllSelected).toBe(false);
    expect(buildCausalMemorySelection(bad).verdict.replicationVerified).toBe(false);
  });

  it('fails harmfulAllSuppressed when a harmful memory gains stable positive effect', () => {
    const bad = clone(input);
    bad.memories = bad.memories.map((m) => m.id === 'h1' ? { ...m, doMemory: 0.9, doPerturbed: 0.88 } : m);
    expect(buildCausalMemorySelection(bad).verdict.harmfulAllSuppressed).toBe(false);
  });

  it('fails irrelevantAllSuppressed when an irrelevant memory gains stable positive effect', () => {
    const bad = clone(input);
    bad.memories = bad.memories.map((m) => m.id === 'i1' ? { ...m, doMemory: 0.9, doPerturbed: 0.88 } : m);
    expect(buildCausalMemorySelection(bad).verdict.irrelevantAllSuppressed).toBe(false);
  });

  it('fails causalExcludesHarm when a harmful memory outranks a useful one by gain', () => {
    const bad = clone(input);
    bad.memories = bad.memories.map((m) => m.id === 'h2' ? { ...m, doMemory: 0.99 } : m);
    const record = buildCausalMemorySelection(bad);
    expect(record.totals.causalHarmfulInTopK).toBeGreaterThan(0);
    expect(record.verdict.causalExcludesHarm).toBe(false);
  });

  it('fails causalAdvantage when the semantic list already contains enough useful memories', () => {
    const bad = clone(input);
    bad.memories = bad.memories.map((m) => ({ ...m, semanticScore: m.kind === 'useful' ? 0.99 : 0.1 }));
    expect(buildCausalMemorySelection(bad).verdict.causalAdvantage).toBe(false);
  });

  it('fails semanticAdmitsHarm when no harmful memory ranks in the semantic top-K', () => {
    const bad = clone(input);
    bad.memories = bad.memories.map((m) => ({ ...m, semanticScore: m.kind === 'harmful' ? 0.01 : m.semanticScore }));
    expect(buildCausalMemorySelection(bad).verdict.semanticAdmitsHarm).toBe(false);
  });

  // ---- validation branches -------------------------------------------------

  const expectThrow = (mutate: (x: CausalMemorySelectionInput) => void): void => {
    const x = clone(input);
    mutate(x);
    expect(() => buildCausalMemorySelection(x)).toThrow();
  };

  it('rejects a wrong schema', () => {
    expectThrow((x) => { (x as { schema: string }).schema = 'wrong'; });
  });
  it('rejects an empty source path', () => {
    expectThrow((x) => { x.source.path = ''; });
  });
  it('rejects a malformed source sha256', () => {
    expectThrow((x) => { x.source.sha256 = 'not-a-digest'; });
  });
  it('rejects empty memories', () => {
    expectThrow((x) => { x.memories = []; });
  });
  it('rejects non-unit tauGain and tauInstability', () => {
    expectThrow((x) => { x.config.tauGain = 2; });
    expectThrow((x) => { x.config.tauInstability = -0.1; });
  });
  it('rejects a non-integer or non-positive topK', () => {
    expectThrow((x) => { x.config.topK = 1.5; });
    expectThrow((x) => { x.config.topK = 0; });
  });
  it('rejects topK above the memory count', () => {
    expectThrow((x) => { x.config.topK = 99; });
  });
  it('rejects non-positive verdict thresholds', () => {
    expectThrow((x) => { x.verdictThresholds.minUsefulSelected = 0; });
    expectThrow((x) => { x.verdictThresholds.minCausalAdvantage = -1; });
  });
  it('rejects empty and duplicate ids', () => {
    expectThrow((x) => { x.memories[0] = { ...x.memories[0]!, id: '' }; });
    expectThrow((x) => { x.memories[1] = { ...x.memories[1]!, id: x.memories[0]!.id }; });
  });
  it('rejects an unknown memory kind', () => {
    expectThrow((x) => { x.memories[0] = { ...x.memories[0]!, kind: 'mystery' as never }; });
  });
  it('rejects non-unit memory scores', () => {
    expectThrow((x) => { x.memories[0] = { ...x.memories[0]!, semanticScore: 3 }; });
    expectThrow((x) => { x.memories[0] = { ...x.memories[0]!, doNone: -1 }; });
    expectThrow((x) => { x.memories[0] = { ...x.memories[0]!, doMemory: 1.2 }; });
    expectThrow((x) => { x.memories[0] = { ...x.memories[0]!, doPerturbed: NaN }; });
  });
});

// ---- check / drift ---------------------------------------------------------

describe('checkCausalMemorySelection', () => {
  const input = loadFixture();

  it('accepts a record that recomputes to itself', () => {
    const record = buildCausalMemorySelection(input);
    expect(() => checkCausalMemorySelection(record, input)).not.toThrow();
  });

  it('rejects a schema mismatch on the record', () => {
    const record = cloneRecord(buildCausalMemorySelection(input));
    (record as { schema: string }).schema = 'wrong';
    expect(() => checkCausalMemorySelection(record, input)).toThrow(RangeError);
  });

  it('rejects a source sha mismatch', () => {
    const record = cloneRecord(buildCausalMemorySelection(input));
    record.source.sha256 = 'a'.repeat(64);
    expect(() => checkCausalMemorySelection(record, input)).toThrow(RangeError);
  });

  it('rejects a malformed record sha even when it matches the input', () => {
    const record = cloneRecord(buildCausalMemorySelection(input));
    const badInput = clone(input);
    badInput.source.sha256 = 'bad';
    record.source.sha256 = 'bad';
    expect(() => checkCausalMemorySelection(record, badInput)).toThrow(RangeError);
  });

  it('rejects a record whose verdict drifted', () => {
    const record = cloneRecord(buildCausalMemorySelection(input));
    record.verdict.causalAdvantage = false;
    expect(() => checkCausalMemorySelection(record, input)).toThrow(RangeError);
  });
});

function cloneRecord(record: CausalMemorySelectionRecord): CausalMemorySelectionRecord {
  return JSON.parse(JSON.stringify(record)) as CausalMemorySelectionRecord;
}

// ---- human-readable lines --------------------------------------------------

describe('causalMemorySelectionLines', () => {
  it('prints metric, seven verdict lines and ranked totals', () => {
    const lines = causalMemorySelectionLines(buildCausalMemorySelection(loadFixture()));
    expect(lines[0]).toBe('metric: causal-memory-selection@cmi@fixture@1');
    expect(lines).toContain('useful all selected: true');
    expect(lines).toContain('harmful all suppressed: true');
    expect(lines).toContain('irrelevant all suppressed: true');
    expect(lines).toContain('semantic admits harm: true');
    expect(lines).toContain('causal excludes harm: true');
    expect(lines).toContain('causal advantage: true');
    expect(lines).toContain('replication verified: true');
    expect(lines).toContain('semantic top-K: h1,h2,i1');
    expect(lines).toContain('causal top-K: u1,u2,u3');
    expect(lines).toContain('selected count: 3');
  });

  it('prints FALSIFIED when the composite does not verify', () => {
    const bad = clone(loadFixture());
    bad.memories = bad.memories.map((m) => m.id === 'u3' ? { ...m, doMemory: 0.5 } : m);
    const lines = causalMemorySelectionLines(buildCausalMemorySelection(bad));
    expect(lines).toContain('replication verified: FALSIFIED');
    expect(lines).toContain('useful all selected: false');
  });
});
