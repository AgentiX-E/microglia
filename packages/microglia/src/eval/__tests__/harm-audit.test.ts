import { describe, expect, it } from 'vitest';
import {
  COVERAGE_BANDS,
  HARM_AUDIT_SCHEMA,
  harmAuditLines,
  harmAuditOf,
  normalizedSql,
  type HarmAuditCase,
} from '../harm-audit.js';

/**
 * The pure half of the mutation audit: a hand-computable fixture whose every cell is asserted,
 * then the degenerate fixtures that exercise the "nothing to divide by" paths and the refusals.
 */

function row(overrides: Partial<HarmAuditCase> & { readonly id: string }): HarmAuditCase {
  return {
    dbId: 'db-a',
    correct: false,
    withoutMemoryCorrect: false,
    predictedSql: 'SELECT 0',
    baselineSql: 'SELECT 0',
    parseOk: true,
    execOk: true,
    coverage: 0.25,
    servedRules: ['rule-1'],
    ...overrides,
  };
}

function fixture(): HarmAuditCase[] {
  return [
    row({ id: 'a', dbId: 'db-x', correct: true, withoutMemoryCorrect: true, predictedSql: 'SELECT 1', baselineSql: 'SELECT 1', coverage: 0.1 }),
    row({ id: 'b', dbId: 'db-x', correct: true, withoutMemoryCorrect: false, predictedSql: 'SELECT 2', baselineSql: 'SELECT 1', coverage: 0.25 }),
    row({ id: 'c', dbId: 'db-x', correct: false, withoutMemoryCorrect: true, predictedSql: 'SELECT 3', baselineSql: 'SELECT 1', servedRules: ['rule-1', 'rule-2'], coverage: 0.25 }),
    row({ id: 'd', dbId: 'db-y', predictedSql: 'SELECT 4', baselineSql: 'SELECT 1', execOk: false, servedRules: ['rule-2'], coverage: 0.6 }),
    row({ id: 'e', dbId: 'db-y', correct: false, withoutMemoryCorrect: true, predictedSql: 'SELECT 5', baselineSql: 'SELECT 1', execOk: false, servedRules: ['rule-2'], coverage: 0.15 }),
    row({ id: 'f', dbId: 'db-y', predictedSql: 'SELECT 6', baselineSql: '  SELECT   6 ', servedRules: ['rule-3'], coverage: 0.5 }),
    row({ id: 'g', dbId: 'db-z', correct: false, withoutMemoryCorrect: true, predictedSql: 'SELECT 7', baselineSql: 'SELECT 1', parseOk: false, execOk: false, servedRules: ['rule-1'], coverage: 0.4 }),
    row({ id: 'h', dbId: 'db-x', correct: true, withoutMemoryCorrect: false, predictedSql: 'SELECT 8', baselineSql: 'SELECT 1', servedRules: ['rule-1'], coverage: 0.9 }),
  ];
}

describe('normalizedSql', () => {
  it('collapses whitespace runs and trims ends without changing case', () => {
    expect(normalizedSql('  SELECT\n\t  a FROM b  ')).toBe('SELECT a FROM b');
    expect(normalizedSql('select  1')).toBe('select 1');
    expect(normalizedSql('select 1')).not.toBe(normalizedSql('SELECT 1'));
  });
});

describe('harmAuditOf', () => {
  it('recomputes the census, mutation precision, strata, execution and rule ledger', () => {
    const report = harmAuditOf(fixture());
    expect(report.schema).toBe(HARM_AUDIT_SCHEMA);
    expect(report.n).toBe(8);
    expect(report.classes).toEqual({ 'stable-correct': 1, 'stable-wrong': 2, gained: 2, lost: 3 });
    expect(report.mutation).toEqual({
      mutated: 6,
      unchanged: 2,
      rate: 0.75,
      flipped: 5,
      precision: 0.4,
      precisionLow: 0.1176,
      precisionHigh: 0.7693,
    });
    expect(report.byServedRules.map((entry) => [entry.rules, entry.cell.n, entry.cell.mutated])).toEqual([
      [1, 7, 5],
      [2, 1, 1],
    ]);
    expect(report.byCoverage.map((entry) => [entry.low, entry.high, entry.cell.n, entry.cell.gained, entry.cell.lost])).toEqual([
      [0, 0.2, 2, 0, 1],
      [0.2, 0.33, 2, 1, 1],
      [0.33, 0.5, 1, 0, 1],
      [0.5, null, 3, 1, 0],
    ]);
    const lowest = report.byCoverage[0]?.cell;
    expect(lowest?.deltaPp).toBe(-50);
    expect(lowest?.ciLowPp).toBe(-148);
    expect(lowest?.ciHighPp).toBe(48);
    expect(lowest?.verdict).toBe('UNRESOLVED');
    expect(report.byDatabase.map((entry) => [entry.dbId, entry.cell.n])).toEqual([
      ['db-x', 4],
      ['db-y', 3],
      ['db-z', 1],
    ]);
    expect(report.execution).toEqual({
      lost: 3,
      parseFailures: 1,
      execFailures: 2,
      breakages: 2,
      share: 0.6667,
      shareLow: 0.2077,
      shareHigh: 0.9385,
    });
    expect(report.rules).toEqual({
      served: 3,
      hurt: 2,
      helped: 1,
      hurtOnly: 1,
      hurtAndHelped: 1,
      lossLinks: 4,
      topTenShare: 1,
    });
  });

  it('reports absent numbers rather than zeros when a stratum or ratio has nothing in it', () => {
    const report = harmAuditOf([
      row({ id: 'solo', correct: true, withoutMemoryCorrect: true, predictedSql: 'SELECT 1', baselineSql: 'SELECT 1', servedRules: [], coverage: 0 }),
    ]);
    expect(report.mutation).toEqual({
      mutated: 0,
      unchanged: 1,
      rate: 0,
      flipped: 0,
      precision: null,
      precisionLow: null,
      precisionHigh: null,
    });
    expect(report.byServedRules[0]?.rules).toBe(0);
    expect(report.byCoverage[0]?.cell.n).toBe(1);
    expect(report.byCoverage[0]?.cell.mdePp).toBe(Infinity);
    expect(report.byCoverage[1]?.cell).toEqual({
      n: 0,
      mutated: 0,
      gained: 0,
      lost: 0,
      deltaPp: null,
      ciLowPp: null,
      ciHighPp: null,
      mdePp: null,
      p: null,
      verdict: null,
    });
    expect(report.execution).toEqual({
      lost: 0,
      parseFailures: 0,
      execFailures: 0,
      breakages: 0,
      share: null,
      shareLow: null,
      shareHigh: null,
    });
    expect(report.rules).toEqual({
      served: 0,
      hurt: 0,
      helped: 0,
      hurtOnly: 0,
      hurtAndHelped: 0,
      lossLinks: 0,
      topTenShare: null,
    });
  });

  it('refuses an empty record, an out-of-range coverage and an unchanged row that flips correctness', () => {
    expect(() => harmAuditOf([])).toThrow(/at least one case/);
    expect(() => harmAuditOf([row({ id: 'bad-cov', coverage: 1.5 })])).toThrow(/coverage outside \[0, 1\]/);
    expect(() => harmAuditOf([row({ id: 'nan-cov', coverage: Number.NaN })])).toThrow(/coverage outside \[0, 1\]/);
    expect(() => harmAuditOf([row({ id: 'flip', correct: true, withoutMemoryCorrect: false })])).toThrow(
      /keeps its SQL but flips correctness/,
    );
  });
});

describe('harmAuditLines', () => {
  it('prints every stratum with its interval, minimum detectable difference and verdict', () => {
    const lines = harmAuditLines(harmAuditOf(fixture()));
    expect(lines[0]).toBe('[harm-audit] n=8 mutated=6 rate=0.7500 precision=0.4000 [0.1176, 0.7693]');
    expect(lines[1]).toBe(
      '[harm-audit] classes stable-correct=1 stable-wrong=2 gained=2 lost=3',
    );
    expect(lines[2]).toBe(
      '[harm-audit] rules=1 n=7 mutated=5 delta=+0.00pp [-56.00, 56.00] mde=80.06pp p=1.0000 UNRESOLVED',
    );
    expect(lines[3]).toBe(
      '[harm-audit] rules=2 n=1 mutated=1 delta=-100.00pp [-296.00, 96.00] mde=280.20pp p=1.0000 UNRESOLVED',
    );
    expect(lines).toContain(
      '[harm-audit] coverage [0, 0.2) n=2 mutated=1 delta=-50.00pp [-148.00, 48.00] mde=140.10pp p=1.0000 UNRESOLVED',
    );
    expect(lines).toContain(
      '[harm-audit] coverage [0.5, 1) n=3 mutated=2 delta=+33.33pp [-32.00, 98.67] mde=93.40pp p=1.0000 UNRESOLVED',
    );
    expect(lines).toContain(
      '[harm-audit] execution lost=3 breakages=2 share=0.6667 [0.2077, 0.9385] parseFailures=1 execFailures=2',
    );
    expect(lines).toContain(
      '[harm-audit] rules served=3 hurt=2 helped=1 hurtOnly=1 hurtAndHelped=1 lossLinks=4 topTenShare=1.0000',
    );
  });

  it('prints n/a and n=0 where the record carries no number', () => {
    const lines = harmAuditLines(
      harmAuditOf([
        row({ id: 'solo', correct: true, withoutMemoryCorrect: true, predictedSql: 'SELECT 1', baselineSql: 'SELECT 1', servedRules: [], coverage: 0 }),
      ]),
    );
    expect(lines[0]).toBe('[harm-audit] n=1 mutated=0 rate=0.0000 precision=n/a');
    expect(lines).toContain('[harm-audit] coverage [0.2, 0.33) n=0');
    expect(lines).toContain('[harm-audit] coverage [0.33, 0.5) n=0');
    expect(lines).toContain('[harm-audit] coverage [0.5, 1) n=0');
    expect(lines).toContain(
      '[harm-audit] execution lost=0 breakages=0 share=n/a parseFailures=0 execFailures=0',
    );
    expect(lines).toContain(
      '[harm-audit] rules served=0 hurt=0 helped=0 hurtOnly=0 hurtAndHelped=0 lossLinks=0 topTenShare=n/a',
    );
  });

  it('publishes the pre-registered coverage bands in order', () => {
    expect(COVERAGE_BANDS).toEqual([
      { low: 0, high: 0.2 },
      { low: 0.2, high: 0.33 },
      { low: 0.33, high: 0.5 },
      { low: 0.5, high: null },
    ]);
  });
});
