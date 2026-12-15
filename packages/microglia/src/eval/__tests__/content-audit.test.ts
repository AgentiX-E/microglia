import { describe, expect, it } from 'vitest';
import {
  CONTENT_AUDIT_SCHEMA,
  CONTENT_FEATURES,
  ORACLE_FEATURES,
  contentAuditLines,
  contentAuditOf,
  mentionsPhrase,
  wordTokens,
  type ContentAuditCase,
} from '../content-audit.js';

/**
 * The pure half of the content-grounding audit: a hand-computable four-row fixture whose every
 * reading is asserted, the degenerate fixture that exercises the "nothing to divide by" paths, the
 * token rules on multi-word and underscore names, the switch from `no-gate` to `actionable`, and
 * the refusals.
 */

const base = {
  dbId: 'db-a',
  question: 'how many alpha rows',
  evidence: '',
  goldSql: 'SELECT beta_col FROM alpha',
};

function row(overrides: Partial<ContentAuditCase> & { readonly id: string }): ContentAuditCase {
  return { ...base, fold: 0, correct: false, withoutMemoryCorrect: false, rules: [], ...overrides };
}

function small(): ContentAuditCase[] {
  return [
    row({ id: 'a', fold: 0, correct: true, withoutMemoryCorrect: false, rules: [{ statement: 'Use alpha when counting alpha rows', when: 'alpha question' }] }),
    row({ id: 'b', fold: 0, correct: false, withoutMemoryCorrect: true, question: 'list beta', rules: [{ statement: 'Avoid beta_table guess', when: null }] }),
    row({ id: 'c', fold: 1, correct: true, withoutMemoryCorrect: false, question: 'alpha total', goldSql: "SELECT beta_col FROM alpha WHERE x = 'needle'", rules: [{ statement: 'must join alpha', when: 'alpha' }] }),
    row({ id: 'd', fold: 1, correct: false, withoutMemoryCorrect: true, question: 'how many gamma', goldSql: "SELECT beta_col FROM alpha WHERE x = 'needle'", rules: [{ statement: 'choose the beta_col by needle', when: 'gamma' }] }),
  ];
}

describe('wordTokens and mentionsPhrase', () => {
  it('splits prose and schema names on the same token rule', () => {
    expect(wordTokens('Free Meal (K-12)')).toEqual(['free', 'meal', 'k', '12']);
    expect(wordTokens('california_schools')).toEqual(['california_schools']);
    expect(wordTokens('...')).toEqual([]);
    expect(mentionsPhrase(['a', 'b', 'c'], ['b', 'c'])).toBe(true);
    expect(mentionsPhrase(['a', 'b'], ['c'])).toBe(false);
    expect(mentionsPhrase(['a', 'b'], ['a', 'b', 'c'])).toBe(false);
    expect(mentionsPhrase(['a', 'b', 'c'], ['a', 'c'])).toBe(false);
    expect(mentionsPhrase(['a', 'b'], [])).toBe(false);
    expect(mentionsPhrase(['a', 'b', 'a', 'b'], ['a', 'b'])).toBe(true);
  });
});

describe('contentAuditOf', () => {
  it('recomputes the four-row fixture feature by feature', () => {
    const report = contentAuditOf(small());
    expect(report.schema).toBe(CONTENT_AUDIT_SCHEMA);
    expect(report.n).toBe(4);
    expect(report.classes).toEqual({ stableCorrect: 0, stableWrong: 0, gained: 2, lost: 2 });
    expect(report.accuracy).toEqual({ none: 0.5, memory: 0.5, deltaPp: 0 });
    expect(report.ceiling).toEqual({ gained: 2, oracleAccuracy: 1, oracleDeltaPp: 50 });
    expect(report.flipped).toEqual({ n: 4, gained: 2, lost: 2 });
    expect(report.mdePp).toBe(140.1);
    expect(report.nullSe).toBe(0.322749);
    expect(report.features.map((entry) => entry.name)).toEqual([...CONTENT_FEATURES]);
    expect(report.features.map((entry) => [entry.name, entry.auc, entry.clears])).toEqual([
      ['named-db-table', 1, false],
      ['named-question-table', 1, false],
      ['named-off-question-table', 0.5, false],
      ['asked-table-share', 1, false],
      ['prescriptive', 0.75, false],
      ['sql-term', 0.75, false],
      ['rule-chars', 0.5, false],
      ['when-present', 0.75, false],
    ]);
    expect(report.features[0]?.z).toBe(1.549193);
    expect(report.features[0]?.p).toBe(0.121335);
    expect(report.features[0]?.holm).toBe(0.97068);
    expect(report.oracle.map((entry) => entry.name)).toEqual([...ORACLE_FEATURES]);
    expect(report.oracle.map((entry) => [entry.name, entry.auc])).toEqual([
      ['gold-table-hit', 1],
      ['gold-column-hit', 0.25],
      ['gold-literal-hit', 0.25],
      ['grounded-share', 0.75],
    ]);
    expect(report.oracle[0]?.holm).toBe(0.48534);
    expect(report.policies.map((entry) => [entry.feature, entry.kept, entry.gained, entry.lost, entry.deltaPp, entry.shareOfCeiling])).toEqual([
      ['named-db-table', 2, 2, 0, 50, 1],
      ['named-question-table', 2, 2, 0, 50, 1],
      ['named-off-question-table', 4, 2, 2, 0, 0],
      ['asked-table-share', 2, 2, 0, 50, 1],
      ['prescriptive', 2, 1, 1, 0, 0],
      ['sql-term', 2, 1, 1, 0, 0],
      ['rule-chars', 0, 0, 0, 0, 0],
      ['when-present', 3, 2, 1, 25, 0.5],
    ]);
    expect(report.policies[0]?.thresholds.map((entry) => [entry.fold, entry.direction, entry.threshold])).toEqual([
      [0, 'ge', 1],
      [1, 'ge', 1],
    ]);
    expect(report.policies[6]?.thresholds.map((entry) => [entry.fold, entry.direction, entry.threshold])).toEqual([
      [0, 'le', 15],
      [1, 'ge', 34],
    ]);
    expect(report.strata.map((entry) => [entry.name, entry.value, entry.cell.n, entry.cell.gained, entry.cell.lost, entry.cell.deltaPp])).toEqual([
      ['gold-table-hit', 'yes', 2, 2, 0, 100],
      ['gold-table-hit', 'no', 2, 0, 2, -100],
      ['named-db-table', 'yes', 2, 2, 0, 100],
      ['named-db-table', 'no', 2, 0, 2, -100],
      ['prescriptive', 'yes', 1, 1, 0, 100],
      ['prescriptive', 'no', 3, 1, 2, -33.3333],
    ]);
    expect(report.strata[0]?.cell.ciLowPp).toBe(-38.5929);
    expect(report.strata[0]?.cell.ciHighPp).toBe(238.5929);
    expect(report.strata[0]?.cell.mdePp).toBe(198.1313);
    expect(report.strata[0]?.cell.p).toBe(0.5);
    expect(report.strata[0]?.cell.verdict).toBe('UNRESOLVED');
    expect(report.verdict).toBe('no-gate');
    expect(report.actionable).toEqual([]);
  });

  it('marks off-question tables, multi-word identifiers and underscore names', () => {
    const cases = [
      row({
        id: 'x',
        fold: 0,
        correct: true,
        question: 'about alpha',
        goldSql: 'SELECT "free meal" FROM alpha JOIN beta ON alpha.id = beta.id WHERE x = \'\'',
        rules: [{ statement: 'the beta table and free meal', when: null }],
      }),
      row({
        id: 'y',
        fold: 1,
        correct: false,
        withoutMemoryCorrect: true,
        question: 'about alpha',
        goldSql: 'SELECT alpha_col FROM alpha',
        rules: [{ statement: 'california schools', when: null }],
      }),
    ];
    const report = contentAuditOf(cases);
    const feature = (name: string): number | null | undefined =>
      report.features.find((entry) => entry.name === name)?.auc;
    // x names beta (off-question) plus the gold column "free meal"; y names neither table exactly
    // because `california schools` is two tokens while the underscore name is one.
    expect(feature('named-off-question-table')).toBe(1);
    expect(report.oracle.find((entry) => entry.name === 'gold-column-hit')?.auc).toBe(1);
    expect(report.strata.find((entry) => entry.name === 'named-db-table' && entry.value === 'yes')?.cell.n).toBe(1);
    expect(report.strata.find((entry) => entry.name === 'named-db-table' && entry.value === 'no')?.cell.n).toBe(1);
  });

  it('treats a case with no served rules as zero content rather than a missing reading', () => {
    const report = contentAuditOf([
      row({ id: 's1', fold: 0, correct: true, withoutMemoryCorrect: true, rules: [] }),
      row({ id: 's2', fold: 1, correct: false, withoutMemoryCorrect: false, rules: [] }),
    ]);
    expect(report.nullSe).toBeNull();
    expect(report.features.every((entry) => entry.auc === null && entry.holm === null && !entry.clears)).toBe(true);
    expect(report.oracle.every((entry) => entry.auc === null && entry.holm === null)).toBe(true);
    expect(report.policies.map((entry) => [entry.feature, entry.kept, entry.deltaPp])).toEqual([
      ['named-db-table', 2, 0],
      ['named-question-table', 2, 0],
      ['named-off-question-table', 2, 0],
      ['asked-table-share', 2, 0],
      ['prescriptive', 2, 0],
      ['sql-term', 2, 0],
      ['rule-chars', 2, 0],
      ['when-present', 2, 0],
    ]);
    const empty = report.strata.find((entry) => entry.name === 'gold-table-hit' && entry.value === 'yes')?.cell;
    expect(empty).toEqual({ n: 0, gained: 0, lost: 0, deltaPp: null, ciLowPp: null, ciHighPp: null, mdePp: null, p: null, verdict: null });
    expect(report.verdict).toBe('no-gate');
  });

  it('turns actionable when a content feature clears Holm and the cross-fitted policy clears MDE', () => {
    const cases: ContentAuditCase[] = [];
    for (let index = 0; index < 80; index += 1) {
      const gained = index % 2 === 0;
      cases.push({
        id: `row#${String(index)}`,
        dbId: 'db-a',
        fold: index < 40 ? 0 : 1,
        question: 'q',
        evidence: '',
        goldSql: 'SELECT 1 FROM alpha',
        correct: gained,
        withoutMemoryCorrect: !gained,
        rules: [{ statement: gained ? 'use alpha' : 'use gamma', when: null }],
      });
    }
    const report = contentAuditOf(cases);
    expect(report.mdePp).toBe(31.3273);
    expect(report.features.find((entry) => entry.name === 'named-db-table')).toMatchObject({
      auc: 1,
      clears: true,
      holm: 0,
    });
    expect(report.features.filter((entry) => entry.clears).map((entry) => entry.name)).toEqual([
      'named-db-table',
      'named-off-question-table',
    ]);
    expect(report.policies.find((entry) => entry.feature === 'named-db-table')).toMatchObject({
      kept: 40,
      gained: 40,
      lost: 0,
      deltaPp: 50,
      shareOfCeiling: 1,
    });
    expect(report.verdict).toBe('actionable');
    expect(report.actionable).toEqual(['named-db-table', 'named-off-question-table']);
    expect(contentAuditLines(report).at(-1)).toBe(
      '[content-audit] verdict actionable actionable=2 features=named-db-table,named-off-question-table',
    );
  });

  it('prints every reading and the verdict as lines', () => {
    const lines = contentAuditLines(contentAuditOf(small()));
    expect(lines).toHaveLength(28);
    expect(lines[0]).toBe('[content-audit] n=4 ceiling=+50.00pp none=0.5000 memory=0.5000 delta=+0.00pp mde=140.10pp');
    expect(lines[1]).toBe('[content-audit] feature named-db-table auc=1.0000 z=+1.55 p=0.1213 holm=0.9707 clears=false');
    expect(lines[9]).toBe('[content-audit] oracle gold-table-hit auc=1.0000 z=+1.55 p=0.1213 holm=0.4853');
    expect(lines[13]).toBe('[content-audit] policy named-db-table kept=2 gained=2 lost=0 delta=+50.00pp share=1.0000');
    expect(lines[21]).toBe('[content-audit] stratum gold-table-hit=yes n=2 gained=2 lost=0 delta=+100.00pp');
    expect(lines[26]).toBe('[content-audit] stratum prescriptive=no n=3 gained=1 lost=2 delta=-33.33pp');
    expect(lines[27]).toBe('[content-audit] verdict no-gate actionable=0');
  });

  it('prints n/a readings when nothing flipped', () => {
    const lines = contentAuditLines(
      contentAuditOf([
        row({ id: 's1', fold: 0, correct: true, withoutMemoryCorrect: true }),
        row({ id: 's2', fold: 1, correct: false, withoutMemoryCorrect: false }),
      ]),
    );
    expect(lines[1]).toBe('[content-audit] feature named-db-table auc=n/a clears=false');
    expect(lines[9]).toBe('[content-audit] oracle gold-table-hit auc=n/a');
    expect(lines[21]).toBe('[content-audit] stratum gold-table-hit=yes n=0 gained=0 lost=0 delta=n/a');
  });

  it('refuses a record that cannot describe a sample', () => {
    const refusals: readonly [string, ContentAuditCase[], string][] = [
      ['empty', [], 'content audit needs at least one case'],
      ['non-integer fold', [row({ id: 'r', fold: 0.5 })], 'case 0 carries a non-integer fold'],
      ['empty id', [row({ id: '  ' })], 'case 0 carries an empty id'],
      ['duplicate id', [row({ id: 'r' }), row({ id: 'r' })], "case 'r' appears twice"],
      ['empty db id', [row({ id: 'r', dbId: ' ' })], "case 'r' carries no database id"],
      ['empty gold sql', [row({ id: 'r', goldSql: '  ' })], "case 'r' carries no gold SQL"],
    ];
    for (const [name, list, message] of refusals) {
      expect(() => contentAuditOf(list), name).toThrow(message);
    }
  });
});
