import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  LATTICE_ANY,
  WRITE_FORM_LATTICE_METRIC,
  WRITE_FORM_LATTICE_SCHEMA,
  buildWriteFormLattice,
  checkWriteFormLattice,
  writeFormLatticeLines,
  type LatticeRow,
  type WriteFormInput,
  type WriteFormItem,
  type WriteFormRecord,
} from '../write-form-lattice.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const fixturePath = path.resolve(here, '../../../../../eval/fixtures/write-form-lattice.json');

const SHA = 'a'.repeat(64);
const CONFIG = { minCoverage: 0.5, replications: 200, seed: 483 } as const;

function loadFixture(): WriteFormInput {
  const bytes = readFileSync(fixturePath);
  const parsed = JSON.parse(bytes.toString('utf8')) as Omit<WriteFormInput, 'source'>;
  return {
    ...parsed,
    source: { path: 'eval/fixtures/write-form-lattice.json', sha256: createHash('sha256').update(bytes).digest('hex') },
  };
}

function item(
  id: string,
  kept: number,
  broke: number,
  kind: string | null = 'constraint',
  field: 'present' | 'absent' | null = 'present',
  status: string | null = 'active',
  episodes = kept + broke,
): WriteFormItem {
  return { id, episodes, kept, broke, kind, field, status };
}

function inputOf(items: readonly WriteFormItem[], pairs?: number): WriteFormInput {
  return {
    schema: WRITE_FORM_LATTICE_SCHEMA,
    source: { path: 'inline', sha256: SHA },
    config: CONFIG,
    pairs: pairs ?? items.reduce((sum, row) => sum + row.episodes, 0),
    items,
  };
}

function row(record: WriteFormRecord, kind: string, field: string, status: string, unknown: string): LatticeRow {
  const found = record.lattice.find(
    (candidate) =>
      candidate.kind === kind && candidate.field === field && candidate.status === status && candidate.unknown === unknown,
  );
  if (found === undefined) throw new Error(`no row ${kind}/${field}/${status}/${unknown}`);
  return found;
}

describe('the committed lattice', () => {
  const input = loadFixture();
  const record = buildWriteFormLattice(input);

  it('identifies itself and pins the fixture bytes', () => {
    expect(record.schema).toBe(WRITE_FORM_LATTICE_SCHEMA);
    expect(record.metric).toBe(WRITE_FORM_LATTICE_METRIC);
    expect(record.source).toEqual(input.source);
    expect(record.source.sha256).toMatch(/^[0-9a-f]{64}$/);
  });

  it('reads the same corpus as R480, R481 and R482', () => {
    expect(record.corpus.items).toBe(43);
    expect(record.corpus.pairs).toBe(291);
    expect(record.corpus.episodeSlots).toBe(291);
    expect(record.corpus.kept).toBe(26);
    expect(record.corpus.broke).toBe(36);
    expect(record.corpus.recovered).toBe(30);
    expect(record.corpus.unknown).toBe(13);
  });

  it('splits the recovered ids by lifecycle status', () => {
    expect(record.corpus.active).toEqual({ items: 12, episodes: 51, kept: 6, broke: 2 });
    expect(record.corpus.retired).toEqual({ items: 18, episodes: 87, kept: 7, broke: 10 });
  });

  it('enumerates every conjunction of kind, field presence, status and unknown mode', () => {
    expect(record.lattice).toHaveLength(72);
    expect(record.lattice).toHaveLength(4 * 3 * 3 * 2);
    expect(record.lattice.filter((candidate) => candidate.usesStatus)).toHaveLength(48);
    expect(input.items.every((entry) => entry.kind === null || entry.status !== null)).toBe(true);
  });

  it('prices the best cell with status at +1.72 pp on 13% coverage', () => {
    const best = record.best.overall;
    expect(best).toMatchObject({ kind: 'procedure', field: LATTICE_ANY, status: 'active', unknown: 'withheld' });
    expect(best.netPp).toBe(1.7182);
    expect(best.kept).toBe(6);
    expect(best.broke).toBe(1);
    expect(best.items).toBe(8);
    expect(best.coverage).toBe(0.1306);
    expect(best.mcnemarP).toBe(0.125);
    expect(best.usesStatus).toBe(true);
  });

  it('prices the best cell without status at +1.37 pp on 22% coverage', () => {
    const best = record.best.withoutStatus;
    expect(best).toMatchObject({ kind: 'procedure', field: LATTICE_ANY, status: LATTICE_ANY, unknown: 'withheld' });
    expect(best.netPp).toBe(1.3746);
    expect(best.kept).toBe(8);
    expect(best.broke).toBe(4);
    expect(best.items).toBe(16);
    expect(best.coverage).toBe(0.2234);
    expect(best.mcnemarP).toBe(0.387695);
    expect(best.usesStatus).toBe(false);
    expect(best.meetsCoverage).toBe(false);
  });

  it('finds the observed maximum below the middle of its own null', () => {
    expect(record.search.all.policies).toBe(72);
    expect(record.search.all.observedMaxNet).toBe(5);
    expect(record.search.all.nullMaxP95).toBe(14);
    expect(record.search.all.p).toBeGreaterThan(0.5);
    expect(record.search.withoutStatus.policies).toBe(24);
    expect(record.search.withoutStatus.observedMaxNet).toBe(4);
    expect(record.search.withoutStatus.p).toBeGreaterThan(0.5);
    expect(record.best.searchAdjustedP).toBe(record.search.withoutStatus.p);
  });

  it('bounds the field-level constraint hypothesis below zero on both sides', () => {
    expect(record.hypothesis).not.toBeNull();
    const hypothesis = record.hypothesis;
    if (hypothesis === null) throw new Error('unreachable');
    expect(hypothesis.served).toMatchObject({ kind: 'constraint', field: 'present', unknown: 'served' });
    expect(hypothesis.served.netPp).toBe(-4.4674);
    expect(hypothesis.withheld.netPp).toBe(-0.6873);
    expect(hypothesis.lowPp).toBe(-4.4674);
    expect(hypothesis.highPp).toBe(-0.6873);
  });

  it('brackets what the shipped status-filtered read path would score here', () => {
    expect(record.readPathToday).not.toBeNull();
    const today = record.readPathToday;
    if (today === null) throw new Error('unreachable');
    expect(today.statusFiltered).toBe(true);
    expect(today.unknownWithheldPp).toBe(1.3746);
    expect(today.unknownServedPp).toBe(-2.4055);
    expect(today.lowPp).toBe(-2.4055);
    expect(today.highPp).toBe(1.3746);
  });

  it('holds the dispatch: the lattice does not beat its null and the hypothesis is not positive', () => {
    expect(record.verdict).toEqual({
      latticeBeatsNull: false,
      hypothesisSignIsPositive: false,
      statusRowsActionable: false,
      dispatchRecommended: false,
    });
    expect(record.claim.dimensions).toHaveLength(4);
    expect(record.claim.limitations.length).toBeGreaterThanOrEqual(4);
  });

  it('recomputes to the committed record byte for byte', () => {
    const stored = JSON.parse(
      readFileSync(path.resolve(here, '../../../../../eval/results/poc-write-form-lattice-r483.json'), 'utf8'),
    ) as WriteFormRecord;
    expect(stored).toEqual(record);
    expect(() => checkWriteFormLattice(stored, input)).not.toThrow();
  });

  it('prints the lattice, the two searches and the three verdict lines', () => {
    const lines = writeFormLatticeLines(record);
    expect(lines[0]).toBe(`metric: ${WRITE_FORM_LATTICE_METRIC}`);
    expect(lines.join('\n')).toContain('lattice: 72 rows');
    expect(lines.join('\n')).toContain('best without status: 1.3746 pp');
    expect(lines.join('\n')).toContain('search all rows: observed max 5');
    expect(lines.join('\n')).toContain('hypothesis (constraint x field): -4.4674 pp .. -0.6873 pp');
    expect(lines.join('\n')).toContain('read path today (status-filtered): -2.4055 pp .. 1.3746 pp');
    expect(lines.at(-1)).toBe('dispatch recommended: FALSE');
  });
});

describe('synthetic lattices', () => {
  it('recommends a dispatch when one form keeps every event and nothing breaks', () => {
    const items = [
      ...Array.from({ length: 12 }, (_, index) => item(`c${index}`, 1, 0, 'constraint', 'present', 'active')),
      item('p0', 0, 1, 'procedure', 'absent', 'retired'),
    ];
    const record = buildWriteFormLattice(inputOf(items));
    expect(record.verdict.latticeBeatsNull).toBe(true);
    expect(record.verdict.hypothesisSignIsPositive).toBe(true);
    expect(record.verdict.dispatchRecommended).toBe(true);
    expect(record.best.withoutStatus.net).toBe(12);
    expect(record.best.withoutStatus.kept).toBe(12);
    const printed = writeFormLatticeLines(record).join('\n');
    expect(printed).toContain('lattice beats null: true');
    expect(printed).toContain('hypothesis sign is positive: true');
    expect(printed).toContain('dispatch recommended: true');
  });

  it('withholds the dispatch when the best form is real but the hypothesis cell breaks', () => {
    const items = [
      ...Array.from({ length: 12 }, (_, index) => item(`p${index}`, 1, 0, 'procedure', 'absent', 'active')),
      item('c0', 0, 4, 'constraint', 'present', 'active'),
    ];
    const record = buildWriteFormLattice(inputOf(items));
    expect(record.verdict.latticeBeatsNull).toBe(true);
    expect(record.verdict.hypothesisSignIsPositive).toBe(false);
    expect(record.verdict.dispatchRecommended).toBe(false);
  });

  it('drops the hypothesis and read-path blocks when the corpus never names those rungs', () => {
    const record = buildWriteFormLattice(inputOf([item('a', 1, 0, 'lexicon', 'absent', 'candidate'), item('b', 0, 1, null, null, null)]));
    expect(record.lattice).toHaveLength(2 * 3 * 2 * 2);
    expect(record.hypothesis).toBeNull();
    expect(record.readPathToday).toBeNull();
    expect(record.verdict.hypothesisSignIsPositive).toBe(false);
    expect(writeFormLatticeLines(record).join('\n')).toContain('hypothesis (constraint x field): undefined');
    expect(writeFormLatticeLines(record).join('\n')).toContain('read path today (status-filtered): undefined');
  });

  it('keeps a corpus with no recovered attribute at all on the wildcard rungs', () => {
    const record = buildWriteFormLattice(inputOf([item('a', 1, 0, null, null, null), item('b', 1, 2, null, null, null)]));
    expect(record.lattice).toHaveLength(1 * 3 * 1 * 2);
    expect(record.corpus.recovered).toBe(0);
    expect(record.corpus.unknown).toBe(2);
    expect(row(record, LATTICE_ANY, LATTICE_ANY, LATTICE_ANY, 'served').kept).toBe(2);
    expect(row(record, LATTICE_ANY, LATTICE_ANY, LATTICE_ANY, 'withheld').kept).toBe(0);
  });

  it('is insensitive to the order items arrive in', () => {
    const items = [item('a', 2, 1), item('b', 1, 2, 'procedure', 'absent', 'retired'), item('c', 1, 0, null, null, null)];
    const forward = buildWriteFormLattice(inputOf(items));
    const reversed = buildWriteFormLattice(inputOf([...items].reverse()));
    expect(forward).toEqual(reversed);
  });

  it('prefers the wider coverage on equal nets and the canonical row on equal coverage', () => {
    const items = [
      item('c1', 1, 1, 'constraint', 'present', 'active'),
      item('p1', 1, 1, 'procedure', 'present', 'active'),
    ];
    const record = buildWriteFormLattice(inputOf(items));
    const tied = record.lattice.filter((candidate) => candidate.net === 0 && candidate.episodes === 4);
    expect(tied.length).toBeGreaterThan(1);
    expect(tied[0]).toMatchObject({ kind: LATTICE_ANY, status: LATTICE_ANY, unknown: 'served' });
    expect(record.best.overall.net).toBe(0);
    expect(record.best.overall.coverage).toBe(1);
  });

  it('marks a policy under the coverage floor as not a policy', () => {
    const items = [item('big', 6, 0, 'constraint', 'present', 'active'), item('small', 1, 0, 'procedure', 'absent', 'retired')];
    const record = buildWriteFormLattice({ ...inputOf(items), config: { ...CONFIG, minCoverage: 0.85 } });
    expect(row(record, 'constraint', LATTICE_ANY, LATTICE_ANY, 'withheld').meetsCoverage).toBe(true);
    expect(row(record, 'procedure', LATTICE_ANY, LATTICE_ANY, 'withheld').meetsCoverage).toBe(false);
  });

  it('counts an item with no discordant event as served without an outcome', () => {
    const record = buildWriteFormLattice(
      inputOf([item('flat', 0, 0, 'constraint', 'present', 'active', 5), item('c', 1, 0, null, null, null)]),
    );
    const served = row(record, 'constraint', 'present', 'active', 'served');
    expect(served.net).toBe(1);
    expect(served.mcnemarP).toBe(1);
    expect(served.episodes).toBe(6);
    expect(row(record, 'constraint', 'present', 'active', 'withheld').net).toBe(0);
  });
});

describe('validation', () => {
  const base = (): WriteFormInput => inputOf([item('a', 1, 0), item('b', 0, 1, 'procedure', 'absent', 'retired')]);

  it('rejects a foreign schema', () => {
    expect(() => buildWriteFormLattice({ ...base(), schema: 'other/1' })).toThrow(/schema/);
  });

  it('rejects a source digest that is not a sha256', () => {
    expect(() => buildWriteFormLattice({ ...base(), source: { path: 'x', sha256: 'abc' } })).toThrow(/sha256/);
  });

  it('rejects an empty item list and a zero pair count', () => {
    expect(() => buildWriteFormLattice(inputOf([], 5))).toThrow(/items must not be empty/);
    expect(() => buildWriteFormLattice({ ...base(), pairs: 0 })).toThrow(/pairs/);
  });

  it('rejects a coverage floor outside (0, 1] and a non-positive replication count', () => {
    expect(() => buildWriteFormLattice({ ...base(), config: { ...CONFIG, minCoverage: 0 } })).toThrow(/minCoverage/);
    expect(() => buildWriteFormLattice({ ...base(), config: { ...CONFIG, replications: 0 } })).toThrow(/replications/);
    expect(() => buildWriteFormLattice({ ...base(), config: { ...CONFIG, seed: -1 } })).toThrow(/seed/);
  });

  it('rejects duplicate ids and impossible counts', () => {
    expect(() => buildWriteFormLattice(inputOf([item('a', 1, 0), item('a', 0, 1)]))).toThrow(/duplicate item a/);
    expect(() => buildWriteFormLattice({ ...inputOf([item('a', 1, 0, 'constraint', 'present', 'active', -1)]), pairs: 5 })).toThrow(/episode count/);
    expect(() =>
      buildWriteFormLattice(inputOf([{ id: 'a', episodes: 1, kept: -1, broke: 2, kind: null, field: null, status: null }])),
    ).toThrow(/negative outcome count/);
    expect(() =>
      buildWriteFormLattice(inputOf([{ id: 'a', episodes: 2, kept: 3, broke: 1, kind: null, field: null, status: null }])),
    ).toThrow(/more discordant events than episodes/);
    expect(() => buildWriteFormLattice({ ...inputOf([item('a', 2, 0)]), pairs: 1 })).toThrow(/more episodes than the corpus has pairs/);
    expect(() => buildWriteFormLattice(inputOf([item('a', 1, 0, 'constraint', null, 'active')]))).toThrow(/all three attributes or none/);
  });

  it('refuses a record that drifted from its inputs', () => {
    const input = base();
    const record = buildWriteFormLattice(input);
    expect(() => checkWriteFormLattice(record, input)).not.toThrow();
    expect(() => checkWriteFormLattice({ ...record, metric: 'other' }, input)).toThrow(/drifted/);
    expect(() => checkWriteFormLattice({ ...record, schema: 'other/1' }, input)).toThrow(/schema mismatch/);
    expect(() => checkWriteFormLattice({ ...record, source: { path: 'x', sha256: 'b'.repeat(64) } }, input)).toThrow(/sha256 mismatch/);
    expect(() => checkWriteFormLattice({ ...record, source: { path: 'x', sha256: 'zz' } }, input)).toThrow(/sha256 hex/);
  });
});
