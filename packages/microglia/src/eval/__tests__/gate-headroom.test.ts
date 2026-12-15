import { describe, expect, it } from 'vitest';
import {
  GATE_FEATURES,
  GATE_HEADROOM_SCHEMA,
  aucOf,
  gateHeadroomLines,
  gateHeadroomOf,
  nullAucSe,
  type GateHeadroomCase,
} from '../gate-headroom.js';

/**
 * The pure half of the gate-headroom audit: hand-computable fixtures whose every reading is
 * asserted, the degenerate fixtures that exercise the "nothing to divide by" paths, the switch
 * from `no-gate` to `actionable`, and the refusals.
 */

function row(overrides: Partial<GateHeadroomCase> & { readonly id: string }): GateHeadroomCase {
  return {
    dbId: 'db-a',
    fold: 0,
    difficulty: 'simple',
    question: 'alpha beta',
    correct: false,
    withoutMemoryCorrect: false,
    coverage: 0.5,
    packChars: 0,
    servedRules: [],
    ...overrides,
  };
}

/** Four paired cases over two folds: two gained, two lost, no stable rows. */
function small(): GateHeadroomCase[] {
  return [
    row({ id: 'a', fold: 0, correct: true, withoutMemoryCorrect: false, coverage: 0.8, packChars: 100, difficulty: 'simple' }),
    row({ id: 'b', fold: 0, correct: false, withoutMemoryCorrect: true, coverage: 0.2, packChars: 40, difficulty: 'moderate' }),
    row({ id: 'c', fold: 1, correct: true, withoutMemoryCorrect: false, coverage: 0.8, packChars: 100, difficulty: 'simple' }),
    row({ id: 'd', fold: 1, correct: false, withoutMemoryCorrect: true, coverage: 0.2, packChars: 40, difficulty: 'moderate' }),
  ];
}

describe('aucOf and nullAucSe', () => {
  it('counts ties as half and returns null over an empty side', () => {
    expect(aucOf([1, 2], [0.5, 1.5])).toBe(0.75);
    expect(aucOf([1], [1])).toBe(0.5);
    expect(aucOf([3], [1])).toBe(1);
    expect(aucOf([], [1])).toBeNull();
    expect(aucOf([1], [])).toBeNull();
  });

  it('computes the distribution-free null standard error', () => {
    expect(nullAucSe(2, 2)).toBeCloseTo(0.322749, 5);
    expect(nullAucSe(20, 20)).toBeCloseTo(0.092421, 5);
    expect(nullAucSe(0, 3)).toBeNull();
  });
});

describe('gateHeadroomOf', () => {
  it('recomputes the ceiling, separation and cross-fitted policies on the small fixture', () => {
    const report = gateHeadroomOf(small());
    expect(report.schema).toBe(GATE_HEADROOM_SCHEMA);
    expect(report.n).toBe(4);
    expect(report.classes).toEqual({ stableCorrect: 0, stableWrong: 0, gained: 2, lost: 2 });
    expect(report.accuracy).toEqual({ none: 0.5, memory: 0.5, deltaPp: 0 });
    expect(report.ceiling).toEqual({ gained: 2, oracleAccuracy: 1, oracleDeltaPp: 50 });
    expect(report.flipped).toEqual({ n: 4, gained: 2, lost: 2 });
    expect(report.mdePp).toBe(140.1);
    expect(report.nullSe).toBe(0.322749);
    expect(report.features.map((entry) => entry.name)).toEqual([...GATE_FEATURES]);
    expect(report.features.map((entry) => [entry.name, entry.auc, entry.clears])).toEqual([
      ['coverage', 1, false],
      ['pack-chars', 1, false],
      ['rule-count', 0.5, false],
      ['when-overlap', 0.5, false],
      ['statement-overlap', 0.5, false],
      ['domain-match', 0.5, false],
      ['rule-credit', 0.5, false],
      ['difficulty', 0, false],
    ]);
    const coverage = report.features[0];
    expect(coverage?.z).toBe(1.549193);
    expect(coverage?.p).toBe(0.121335);
    expect(coverage?.holm).toBe(0.97068);
    expect(report.policies.map((entry) => [entry.feature, entry.kept, entry.gained, entry.lost, entry.deltaPp, entry.shareOfCeiling])).toEqual([
      ['coverage', 2, 2, 0, 50, 1],
      ['pack-chars', 2, 2, 0, 50, 1],
      ['rule-count', 4, 2, 2, 0, 0],
      ['when-overlap', 4, 2, 2, 0, 0],
      ['statement-overlap', 4, 2, 2, 0, 0],
      ['domain-match', 4, 2, 2, 0, 0],
      ['rule-credit', 4, 2, 2, 0, 0],
      ['difficulty', 2, 2, 0, 50, 1],
    ]);
    expect(report.policies[0]?.thresholds.map((entry) => [entry.fold, entry.direction, entry.threshold])).toEqual([
      [0, 'ge', 0.8],
      [1, 'ge', 0.8],
    ]);
    expect(report.policies[7]?.thresholds.map((entry) => [entry.fold, entry.direction, entry.threshold])).toEqual([
      [0, 'le', 0],
      [1, 'le', 0],
    ]);
    expect(report.verdict).toBe('no-gate');
    expect(report.actionable).toEqual([]);
  });

  it('computes cross-fold rule credit by statement text and ignores the held-out fold', () => {
    const cases = [
      row({
        id: 'g',
        fold: 0,
        correct: true,
        withoutMemoryCorrect: false,
        servedRules: [{ domain: null, statement: '  shared rule  ', when: null }],
      }),
      row({
        id: 'l',
        fold: 1,
        correct: false,
        withoutMemoryCorrect: true,
        servedRules: [{ domain: null, statement: 'shared rule', when: null }],
      }),
    ];
    const report = gateHeadroomOf(cases);
    // The gained row is scored only by fold 1's outcome for that statement: it hurt once, so its
    // credit is (0 - 1) / (1 + 1) = -0.5, trailing the lost row's (1 - 0) / (1 + 1) = +0.5.
    const credit = report.features.find((entry) => entry.name === 'rule-credit');
    expect(credit?.auc).toBe(0);
    const policy = report.policies.find((entry) => entry.feature === 'rule-credit');
    expect(policy?.kept).toBe(1);
    expect(policy?.gained).toBe(0);
    expect(policy?.lost).toBe(1);
    expect(policy?.deltaPp).toBe(-50);
    expect(policy?.shareOfCeiling).toBe(-1);
  });

  it('computes lexical overlaps, domain match and rule count from the served rules', () => {
    const cases = [
      row({
        id: 'g',
        fold: 0,
        correct: true,
        withoutMemoryCorrect: false,
        question: 'Which region has alpha beta?',
        servedRules: [
          { domain: 'other', statement: 'alpha beta gamma', when: 'alpha beta delta' },
          { domain: 'db-a', statement: 'omega', when: null },
        ],
      }),
      row({
        id: 'l',
        fold: 1,
        correct: false,
        withoutMemoryCorrect: true,
        question: 'delta epsilon',
        servedRules: [{ domain: 'other', statement: 'alpha', when: 'delta' }],
      }),
    ];
    const report = gateHeadroomOf(cases);
    const byName = new Map(report.features.map((entry) => [entry.name, entry.auc]));
    // Gained: when-overlap 2/3, statement-overlap 2/3, rule count 2, domain match 1.
    // Lost: when-overlap 1/1, statement-overlap 0/1, rule count 1, domain match 0.
    expect(byName.get('when-overlap')).toBe(0);
    expect(byName.get('statement-overlap')).toBe(1);
    expect(byName.get('rule-count')).toBe(1);
    expect(byName.get('domain-match')).toBe(1);
  });

  it('scores a rule whose text carries no tokens and a question with only punctuation as zero overlap', () => {
    const cases = [
      row({
        id: 'p1',
        fold: 0,
        correct: true,
        withoutMemoryCorrect: false,
        question: '???',
        servedRules: [{ domain: null, statement: '!!!', when: '!!!' }],
      }),
      row({ id: 'p2', fold: 1, correct: false, withoutMemoryCorrect: true, question: '???', servedRules: [] }),
    ];
    const report = gateHeadroomOf(cases);
    const overlaps = report.features.filter((entry) => entry.name === 'when-overlap' || entry.name === 'statement-overlap');
    expect(overlaps.map((entry) => entry.auc)).toEqual([0.5, 0.5]);
  });

  it('breaks policy ties by preferring >= and then the smaller threshold', () => {
    const cases: GateHeadroomCase[] = [
      row({ id: 'g1', fold: 0, correct: true, withoutMemoryCorrect: false, packChars: 10 }),
      row({ id: 'l1', fold: 0, correct: false, withoutMemoryCorrect: true, packChars: 15 }),
      row({ id: 'g2', fold: 0, correct: true, withoutMemoryCorrect: false, packChars: 20 }),
      row({ id: 'g3', fold: 1, correct: true, withoutMemoryCorrect: false, packChars: 10 }),
      row({ id: 'l2', fold: 1, correct: false, withoutMemoryCorrect: true, packChars: 15 }),
      row({ id: 'g4', fold: 1, correct: true, withoutMemoryCorrect: false, packChars: 20 }),
    ];
    const report = gateHeadroomOf(cases);
    const policy = report.policies.find((entry) => entry.feature === 'pack-chars');
    expect(policy?.thresholds).toEqual([
      { fold: 0, direction: 'ge', threshold: 10 },
      { fold: 1, direction: 'ge', threshold: 10 },
    ]);
    expect(policy?.kept).toBe(6);
    expect(policy?.gained).toBe(4);
    expect(policy?.lost).toBe(2);
    expect(policy?.deltaPp).toBe(33.3333);
  });

  it('turns actionable only when a feature clears Holm and its policy clears the MDE', () => {
    const cases: GateHeadroomCase[] = [];
    for (const fold of [0, 1]) {
      for (let index = 0; index < 10; index += 1) {
        cases.push(
          row({ id: `g${String(fold)}-${String(index)}`, fold, correct: true, withoutMemoryCorrect: false, coverage: 0.9 }),
        );
        cases.push(
          row({ id: `l${String(fold)}-${String(index)}`, fold, correct: false, withoutMemoryCorrect: true, coverage: 0.1 }),
        );
      }
    }
    const report = gateHeadroomOf(cases);
    expect(report.n).toBe(40);
    expect(report.mdePp).toBe(44.3035);
    const coverage = report.features.find((entry) => entry.name === 'coverage');
    expect(coverage?.auc).toBe(1);
    expect(coverage?.z).toBe(5.410018);
    expect(coverage?.p).toBe(0);
    expect(coverage?.holm).toBe(0);
    expect(coverage?.clears).toBe(true);
    const policy = report.policies.find((entry) => entry.feature === 'coverage');
    expect(policy?.kept).toBe(20);
    expect(policy?.deltaPp).toBe(50);
    expect(report.verdict).toBe('actionable');
    expect(report.actionable).toEqual(['coverage']);
  });

  it('reports absent numbers rather than zeros when nothing flipped', () => {
    const report = gateHeadroomOf([
      row({ id: 's', correct: true, withoutMemoryCorrect: true }),
      row({ id: 't', fold: 1, correct: true, withoutMemoryCorrect: true }),
    ]);
    expect(report.classes).toEqual({ stableCorrect: 2, stableWrong: 0, gained: 0, lost: 0 });
    expect(report.ceiling.oracleDeltaPp).toBe(0);
    expect(report.flipped).toEqual({ n: 0, gained: 0, lost: 0 });
    expect(report.nullSe).toBeNull();
    expect(report.features[0]).toEqual({ name: 'coverage', auc: null, z: null, p: null, holm: null, clears: false });
    expect(report.policies[0]?.shareOfCeiling).toBe(0);
    expect(report.verdict).toBe('no-gate');
  });

  it('refuses an empty record, out-of-range coverage, negative pack length, a non-integer fold and unknown difficulty', () => {
    expect(() => gateHeadroomOf([])).toThrow(/at least one case/);
    expect(() => gateHeadroomOf([row({ id: 'bad-cov', coverage: 1.5 })])).toThrow(/coverage outside \[0, 1\]/);
    expect(() => gateHeadroomOf([row({ id: 'nan-cov', coverage: Number.NaN })])).toThrow(/coverage outside \[0, 1\]/);
    expect(() => gateHeadroomOf([row({ id: 'neg-len', packChars: -1 })])).toThrow(/negative pack length/);
    expect(() => gateHeadroomOf([row({ id: 'bad-fold', fold: 1.5 })])).toThrow(/non-integer fold/);
    expect(() => gateHeadroomOf([row({ id: 'bad-diff', difficulty: 'hard' })])).toThrow(/unknown difficulty 'hard'/);
    expect(() =>
      gateHeadroomOf([
        row({ id: 'solo-a', fold: 0, correct: true, withoutMemoryCorrect: false }),
        row({ id: 'solo-b', fold: 0, correct: false, withoutMemoryCorrect: true }),
      ]),
    ).toThrow(/empty training set/);
  });
});

describe('gateHeadroomLines', () => {
  it('prints the overall line, eight feature lines, eight policy lines and the verdict', () => {
    const lines = gateHeadroomLines(gateHeadroomOf(small()));
    expect(lines).toHaveLength(18);
    expect(lines[0]).toBe(
      '[gate-headroom] n=4 ceiling=+50.00pp none=0.5000 memory=0.5000 delta=+0.00pp mde=140.10pp',
    );
    expect(lines[1]).toBe('[gate-headroom] feature coverage auc=1.0000 z=+1.55 p=0.1213 holm=0.9707 clears=false');
    expect(lines[3]).toBe('[gate-headroom] feature rule-count auc=0.5000 z=+0.00 p=1.0000 holm=1.0000 clears=false');
    expect(lines[9]).toBe('[gate-headroom] policy coverage kept=2 gained=2 lost=0 delta=+50.00pp share=1.0000');
    expect(lines[11]).toBe('[gate-headroom] policy rule-count kept=4 gained=2 lost=2 delta=+0.00pp share=0.0000');
    expect(lines[17]).toBe('[gate-headroom] verdict no-gate actionable=0');
  });

  it('prints n/a for a feature with no flipped rows and names the actionable features', () => {
    const emptyLines = gateHeadroomLines(
      gateHeadroomOf([
        row({ id: 's', correct: true, withoutMemoryCorrect: true }),
        row({ id: 't', fold: 1, correct: true, withoutMemoryCorrect: true }),
      ]),
    );
    expect(emptyLines[1]).toBe('[gate-headroom] feature coverage auc=n/a clears=false');

    const actionableCases: GateHeadroomCase[] = [];
    for (const fold of [0, 1]) {
      for (let index = 0; index < 10; index += 1) {
        actionableCases.push(
          row({ id: `g${String(fold)}-${String(index)}`, fold, correct: true, withoutMemoryCorrect: false, coverage: 0.9 }),
        );
        actionableCases.push(
          row({ id: `l${String(fold)}-${String(index)}`, fold, correct: false, withoutMemoryCorrect: true, coverage: 0.1 }),
        );
      }
    }
    const actionableLines = gateHeadroomLines(gateHeadroomOf(actionableCases));
    expect(actionableLines[17]).toBe('[gate-headroom] verdict actionable actionable=1 features=coverage');
  });
});
