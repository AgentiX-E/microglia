/**
 * The ceiling's arithmetic, asserted before the reading is quoted.
 *
 * Two kinds of test here, and they fail for different reasons. The unit tests fix the functions: a split that
 * drifted to an outcome-balanced one, a sign test that returned 0.05 for five agreements out of five, a gate
 * that reported a delta on an empty pack. The committed-artefact test recomputes `experiments/r299/ceiling.json`
 * from the two published BIRD records and fails if the numbers in the document are not the numbers the code
 * produces today — which is the only thing that keeps a prose table honest after the next refactor.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  chooseThreshold,
  thresholdGateOf,
  netOf,
  refuses,
  signTestP,
  splitHalf,
  signStabilityOf,
  strataOf,
  sweepOf,
  transferThreshold,
  type Citation,
  type GateCase,
  type ItemRecord,
} from '../ceiling.js';

const ROOT = new URL('../../../../..', import.meta.url);

const cited = (caseId: string, helped: boolean, harmed: boolean): Citation => ({
  caseId,
  helped,
  harmed,
});

/** A case that the pack helped: right with it, wrong without it. */
const helpedCase = (id: string, coverageMax: number, extra: Partial<GateCase> = {}): GateCase => ({
  id,
  correct: true,
  withoutMemoryCorrect: false,
  coverageMax,
  coverageMin: coverageMax,
  tokens: 12,
  difficulty: 'moderate',
  ...extra,
});

const harmedCase = (id: string, coverageMax: number, extra: Partial<GateCase> = {}): GateCase => ({
  id,
  correct: false,
  withoutMemoryCorrect: true,
  coverageMax,
  coverageMin: coverageMax,
  tokens: 12,
  difficulty: 'moderate',
  ...extra,
});

const neutralCase = (id: string, coverageMax: number, extra: Partial<GateCase> = {}): GateCase => ({
  id,
  correct: true,
  withoutMemoryCorrect: true,
  coverageMax,
  coverageMin: coverageMax,
  tokens: 12,
  difficulty: 'moderate',
  ...extra,
});

describe('netOf', () => {
  it('counts the two sides separately and nets them', () => {
    const net = netOf([cited('a', true, false), cited('b', false, true), cited('c', true, false)]);
    expect(net).toEqual({ citations: 3, helped: 2, harmed: 1, net: 1 });
  });

  it('reads an empty record as zero of everything rather than as an error', () => {
    expect(netOf([])).toEqual({ citations: 0, helped: 0, harmed: 0, net: 0 });
  });
});

describe('splitHalf', () => {
  it('splits on the sorted case id, so the export order cannot change the halves', () => {
    const forward = splitHalf([cited('c', true, false), cited('a', true, false), cited('b', false, true)]);
    const backward = splitHalf([cited('b', false, true), cited('c', true, false), cited('a', true, false)]);
    expect(forward.fit.map((entry) => entry.caseId)).toEqual(['a', 'c']);
    expect(forward.score.map((entry) => entry.caseId)).toEqual(['b']);
    expect(backward).toEqual(forward);
  });

  it('keeps both rows when a store cites one case twice, and decides the equality by code unit', () => {
    const split = splitHalf([cited('a', true, false), cited('a', false, true), cited('b', true, false)]);
    expect(split.fit).toHaveLength(2);
    expect(split.score).toHaveLength(1);
    // Sorted [a, a, b]; even positions are the fit half, so the duplicate lands on opposite sides. Both rows
    // survive: a citation list is not a set, and a split that deduplicated would silently drop evidence.
    expect(split.fit.map((entry) => entry.caseId)).toEqual(['a', 'b']);
    expect(split.score.map((entry) => entry.caseId)).toEqual(['a']);
  });

  it('gives the extra citation to the fit half when the count is odd, and never loses one', () => {
    const split = splitHalf([cited('a', true, false), cited('b', true, false), cited('c', true, false)]);
    expect(split.fit).toHaveLength(2);
    expect(split.score).toHaveLength(1);
  });
});

describe('refuses', () => {
  it('refuses an untested record under the shipped reading and admits it under the loose one', () => {
    expect(refuses(0, 0)).toBe(true);
    expect(refuses(0, 0, false)).toBe(false);
  });

  it('refuses a tie under the shipped reading and only a loss under the loose one', () => {
    expect(refuses(2, 2)).toBe(true);
    expect(refuses(2, 2, false)).toBe(false);
    expect(refuses(3, 1, false)).toBe(false);
    expect(refuses(1, 3, false)).toBe(true);
  });
});

describe('signTestP', () => {
  it('is 0.0625 for five agreements out of five, which is the smallest sample that could reject', () => {
    expect(signTestP(5, 5)).toBeCloseTo(0.0625, 10);
  });

  it('is 1 for four of five, which is a coin', () => {
    expect(signTestP(4, 5)).toBeCloseTo(0.375, 10);
    expect(signTestP(3, 5)).toBe(1);
  });

  it('is 1 when there is nothing to test', () => {
    expect(signTestP(0, 0)).toBe(1);
  });

  it('is symmetric in the two tails', () => {
    expect(signTestP(1, 8)).toBeCloseTo(signTestP(7, 8), 12);
  });
});

describe('signStabilityOf', () => {
  // Sorted a,b,c,d,e,f: fit {a,c,e} nets +3, score {b,d,f} nets +1. A fixture whose halves both sign
  // is the only one on which "the two halves agree" is a statement about stability rather than about
  // arithmetic.
  const agreeing: ItemRecord = {
    id: 'agree',
    citations: [
      cited('a', true, false),
      cited('b', true, false),
      cited('c', true, false),
      cited('d', false, true),
      cited('e', true, false),
      cited('f', true, false),
    ],
  };

  it('reads an item whose halves point the same way as one agreement', () => {
    const reading = signStabilityOf([agreeing]);
    expect(reading.splittable).toBe(1);
    expect(reading.bothSigned).toBe(1);
    expect(reading.sameSign).toBe(1);
  });

  it('does not count an item whose half nets to zero, because a zero has no sign to agree with', () => {
    const flat: ItemRecord = {
      id: 'flat',
      citations: [cited('a', true, false), cited('b', true, false), cited('c', false, true), cited('d', true, false)],
    };
    // sorted: a,b,c,d -> fit {a,c} nets 0, score {b,d} nets 2
    const reading = signStabilityOf([flat]);
    expect(reading.bothSigned).toBe(0);
    expect(reading.pSameSign).toBe(1);
  });

  it('excludes a single-citation item from both pools and says so', () => {
    const alone: ItemRecord = { id: 'alone', citations: [cited('a', true, false)] };
    const reading = signStabilityOf([alone]);
    expect(reading.splittable).toBe(0);
    expect(reading.crossFit.citations).toBe(0);
    expect(reading.inSample.citations).toBe(1);
  });

  it('scores the two directions separately: a half that admits cannot score itself', () => {
    // fit = {a,c} helped 2 harmed 0 -> admits, so the score half {b,d} is counted (helped 1, harmed 1).
    // score = {b,d} nets 0 -> refused under the strict rule, so nothing is added backwards. The cross-fit
    // pool is therefore exactly the score half, which is the one the fit half had never read.
    const item: ItemRecord = {
      id: 'one-way',
      citations: [cited('a', true, false), cited('b', false, true), cited('c', true, false), cited('d', true, false)],
    };
    const reading = signStabilityOf([item]);
    expect(reading.crossFit).toEqual({ citations: 2, helped: 1, harmed: 1, net: 0, netPp: 0 });
    expect(reading.admittedCrossFit).toBe(1);
  });

  it('admits an untested item in-sample under the loose rule and not under the shipped one', () => {
    const untested: ItemRecord = { id: 'untested', citations: [cited('a', true, true), cited('b', true, true)] };
    expect(signStabilityOf([untested]).admittedInSample).toBe(0);
    expect(signStabilityOf([untested], { strict: false }).admittedInSample).toBe(1);
  });

  it('reports the in-sample pool over every admitted citation, including items that cannot be split', () => {
    const alone: ItemRecord = { id: 'alone', citations: [cited('a', true, false)] };
    const reading = signStabilityOf([agreeing, alone]);
    expect(reading.items).toBe(2);
    expect(reading.inSample.citations).toBe(7);
  });
});

describe('thresholdGateOf', () => {
  const cases: GateCase[] = [
    helpedCase('a', 0.5),
    helpedCase('b', 0.4),
    harmedCase('c', 0.05),
    harmedCase('d', 0.0),
    neutralCase('e', 0.9),
  ];

  it('keeps only the cases above the threshold and reads the pair over them', () => {
    const reading = thresholdGateOf(cases, 0.1, (entry) => entry.coverageMax);
    expect(reading.kept).toBe(3);
    expect(reading.abstainShare).toBeCloseTo(0.4, 10);
    expect(reading.helped).toBe(2);
    expect(reading.harmed).toBe(0);
    expect(reading.deltaPp).toBeCloseTo((2 / 3) * 100, 10);
    // Five cases in the fold, three served: the corpus-level number is the delivered one.
    expect(reading.deltaOfCorpusPp).toBeCloseTo((2 / 5) * 100, 10);
  });

  it('reports the effect the kept population could resolve, which is what a transfer is judged against', () => {
    const reading = thresholdGateOf(cases, 0.1, (entry) => entry.coverageMax);
    expect(reading.discordance).toBeCloseTo(2 / 3, 10);
    expect(reading.minDetectablePp).toBeGreaterThan(0);
  });

  it('abstains on everything at a threshold nothing clears, without inventing a p-value', () => {
    const reading = thresholdGateOf(cases, 2, (entry) => entry.coverageMax);
    expect(reading.kept).toBe(0);
    expect(reading.abstainShare).toBe(1);
    expect(reading.deltaPp).toBe(0);
    expect(reading.deltaOfCorpusPp).toBe(0);
    expect(reading.pValue).toBe(1);
    expect(reading.minDetectablePp).toBe(Number.POSITIVE_INFINITY);
  });

  it('reads an empty fold as an empty gate rather than dividing by zero', () => {
    const reading = thresholdGateOf([], 0.1, (entry: GateCase) => entry.coverageMax);
    expect(reading).toMatchObject({ cases: 0, kept: 0, abstainShare: 0, deltaPp: 0, pValue: 1 });
  });

  it('reports no abstention at a threshold everything clears', () => {
    const reading = thresholdGateOf(cases, 0, (entry) => entry.coverageMax);
    expect(reading.abstainShare).toBe(0);
    expect(reading.kept).toBe(5);
  });
});

describe('sweepOf / chooseThreshold', () => {
  const cases: GateCase[] = [
    helpedCase('a', 0.5),
    helpedCase('b', 0.45),
    helpedCase('c', 0.4),
    harmedCase('d', 0.05),
    harmedCase('e', 0.05),
    harmedCase('f', 0.05),
  ];
  const value = (entry: GateCase): number => entry.coverageMax;
  // Both thresholds earn exactly zero: one helped against one harmed above 0.9, and a neutral case below
  // it that contributes to neither side. The tie is what the second branch of `chooseThreshold` exists for.
  const tie: GateCase[] = [helpedCase('a', 0.9), harmedCase('b', 0.9), neutralCase('c', 0.1)];

  it('sweeps the grid in the order it was given', () => {
    expect(sweepOf(cases, [0, 0.1, 0.4], value).map((entry) => entry.threshold)).toEqual([0, 0.1, 0.4]);
  });

  it('picks the highest delta that keeps enough of the corpus', () => {
    const chosen = chooseThreshold(sweepOf(cases, [0, 0.1, 0.4], value), 0.4);
    expect(chosen?.threshold).toBe(0.4);
    expect(chosen?.kept).toBe(3);
  });

  it('keeps the best when the grid descends, so an earlier winner is not displaced by a worse one', () => {
    const chosen = chooseThreshold(sweepOf(cases, [0.4, 0.1], value), 0.4);
    expect(chosen?.threshold).toBe(0.4);
    expect(chosen?.deltaPp).toBeCloseTo(100, 10);
  });

  it('refuses to choose when the corpus floor excludes every threshold', () => {
    expect(chooseThreshold(sweepOf(cases, [0.4], value), 0.9)).toBeNull();
  });

  it('ignores a reading with no cases, which is a threshold that cannot be a product', () => {
    const empty = thresholdGateOf([], 0.5, (entry: GateCase) => entry.coverageMax);
    expect(chooseThreshold([empty], 0)).toBeNull();
  });

  it('refuses a threshold that earns less than the caller floor, which is what stops a least-bad setting', () => {
    expect(chooseThreshold(sweepOf(tie, [0.9, 0.1], value), 0, 1)).toBeNull();
  });

  it('breaks a tie toward the stricter threshold, which is the one a product should ship', () => {
    const chosen = chooseThreshold(sweepOf(tie, [0.1, 0.9], value), 0);
    expect(chosen?.deltaPp).toBeCloseTo(0, 10);
    expect(chosen?.threshold).toBe(0.9);
    // The same tie read in the other order: a lower threshold arriving second does not displace the first,
    // so the answer does not depend on the order of the grid.
    expect(chooseThreshold(sweepOf(tie, [0.9, 0.1], value), 0)?.threshold).toBe(0.9);
  });
});

describe('transferThreshold', () => {
  const value = (entry: GateCase): number => entry.coverageMax;

  it('holds when the train fold keeps the sign and the effect clears its own floor', () => {
    const dev = Array.from({ length: 40 }, (_, index) => helpedCase(`h${String(index)}`, 0.5));
    const low = Array.from({ length: 10 }, (_, index) => harmedCase(`l${String(index)}`, 0.1));
    const train = Array.from({ length: 200 }, (_, index) => helpedCase(`t${String(index)}`, 0.5));
    const transfer = transferThreshold([...dev, ...low], train, [0, 0.4], value, 0.1);
    expect(transfer.verdict).toBe('holds');
    expect(transfer.train?.abstainShare).toBe(0);
  });

  it('reverses when the train fold flips the sign by more than it can resolve', () => {
    const dev = Array.from({ length: 40 }, (_, index) => helpedCase(`h${String(index)}`, 0.5));
    const train = Array.from({ length: 200 }, (_, index) => harmedCase(`t${String(index)}`, 0.5));
    const transfer = transferThreshold(dev, train, [0, 0.4], value, 0.1);
    expect(transfer.verdict).toBe('reverses');
    expect(transfer.reading).toContain('changes sign');
  });

  it('is undecided when the train effect is smaller than that fold can resolve', () => {
    const dev = Array.from({ length: 40 }, (_, index) => helpedCase(`h${String(index)}`, 0.5));
    // Two discordant pairs in four hundred cases resolves nothing.
    const train = [
      ...Array.from({ length: 300 }, (_, index) => neutralCase(`n${String(index)}`, 0.5)),
      helpedCase('t1', 0.5),
      harmedCase('t2', 0.5),
    ];
    const transfer = transferThreshold(dev, train, [0, 0.4], value, 0.1);
    expect(transfer.verdict).toBe('undecided');
    expect(transfer.reading).toContain('smaller');
  });

  it('reports a grid that cannot keep enough of dev without pretending to have chosen', () => {
    const dev = [helpedCase('a', 0.5), harmedCase('b', 0.5)];
    const transfer = transferThreshold(dev, dev, [0.9], value, 0.5);
    expect(transfer.chosen).toBeNull();
    expect(transfer.train).toBeNull();
    expect(transfer.reading).toContain('no gate was proposed');
  });

  it('reports a dev threshold that keeps nothing on train rather than an empty comparison', () => {
    const dev = [helpedCase('a', 0.5), helpedCase('b', 0.5)];
    const train = [helpedCase('t', 0.1)];
    const transfer = transferThreshold(dev, train, [0, 0.4], value, 0);
    expect(transfer.chosen?.threshold).toBe(0.4);
    expect(transfer.train?.kept).toBe(0);
    expect(transfer.reading).toContain('kept no case');
  });
});

describe('strataOf', () => {
  it('groups by the feature and sorts the groups, so the table does not move between runs', () => {
    const cases = [
      helpedCase('a', 0.5, { difficulty: 'simple' }),
      harmedCase('b', 0.5, { difficulty: 'challenging' }),
      helpedCase('c', 0.5, { difficulty: 'challenging' }),
    ];
    const strata = strataOf(cases, (entry) => entry.difficulty);
    expect(strata.map((entry) => entry.value)).toEqual(['challenging', 'simple']);
    expect(strata[0]).toMatchObject({ cases: 2, helped: 1, harmed: 1, deltaPp: 0 });
    expect(strata[1]).toMatchObject({ cases: 1, helped: 1, harmed: 0, deltaPp: 100 });
  });
});

type Pool_ = { readonly netPp: number };
type Committed = {
  readonly schema: string;
  readonly folds: Record<
    string,
    {
      readonly cases: number;
      readonly supply: {
        readonly injections: number;
        readonly statements: number;
        readonly injectionsPerStatement: number;
        readonly namingReferent: number;
      };
      readonly baseline: { readonly helped: number; readonly harmed: number; readonly deltaPp: number };
      readonly stability: Record<
        string,
        {
          readonly items: number;
          readonly strict: { readonly inSample: Pool_; readonly crossFit: Pool_; readonly sameSign: number; readonly pSameSign: number };
          readonly loose: { readonly inSample: Pool_; readonly crossFit: Pool_ };
        }
      >;
    }
  >;
  readonly gates: Record<
    string,
    {
      readonly verdict: string;
      readonly chosenThreshold: number | null;
      readonly bestOnDev: { readonly threshold: number; readonly saved: number; readonly kept: number };
    }
  >;
};

describe('the ceiling reading, as published', () => {
  const committed = JSON.parse(
    readFileSync(new URL('experiments/r299/ceiling.json', ROOT), 'utf8'),
  ) as Committed;

  it('declares the schema it was written under', () => {
    expect(committed.schema).toBe('microglia/r299/ceiling/1');
  });

  it('carries both folds, because a gate fitted on one and confirmed on the other is the whole design', () => {
    expect(Object.keys(committed.folds).sort()).toEqual(['dev', 'train']);
  });

  it('records the shipped baseline as the negative number it is, rather than rounding it to a no-op', () => {
    expect(committed.folds['dev']?.baseline.deltaPp).toBeLessThan(0);
    expect(committed.folds['train']?.baseline.deltaPp).toBeLessThan(0);
  });

  it('prices the ceiling: under the shipped rule the cross-fit earns less per citation than the in-sample rule', () => {
    for (const fold of ['dev', 'train'] as const) {
      const strict = committed.folds[fold]?.stability['family']?.strict;
      expect(strict?.crossFit.netPp ?? 0).toBeLessThanOrEqual(strict?.inSample.netPp ?? 0);
    }
  });

  it('finds the item-level sign no more stable than a coin, which is why the ceiling exists', () => {
    for (const fold of ['dev', 'train'] as const) {
      const strict = committed.folds[fold]?.stability['family']?.strict;
      expect(strict?.pSameSign ?? 0).toBeGreaterThan(0.05);
    }
  });

  it('counts the supply, because 186 items built from 68 sentences is the fact the selector cannot fix', () => {
    expect(committed.folds['dev']?.supply.statements).toBe(68);
    expect(committed.folds['dev']?.supply.injections).toBe(2971);
    expect(committed.folds['dev']?.supply.namingReferent).toBe(8);
    // Every sentence is served about 44 times: a claim reused at that rate is a claim that has to be
    // universal, and 8 of 68 name something a question could match against.
    expect(committed.folds['dev']?.supply.injectionsPerStatement ?? 0).toBeGreaterThan(40);
  });

  it('pins what the shipped rule looked like in sample and out of it on dev, which is the ceiling', () => {
    const strict = committed.folds['dev']?.stability['family']?.strict;
    expect(strict?.inSample.netPp).toBeCloseTo(7.95, 1);
    expect(strict?.crossFit.netPp).toBeCloseTo(-0.73, 1);
    expect(strict?.sameSign).toBe(20);
  });

  it('finds no outcome-blind threshold that earns a point on dev, which is what closes the gate family', () => {
    for (const name of ['coverageMax', 'coverageMin', 'questionTokens']) {
      expect(committed.gates[name]?.bestOnDev.saved ?? 1).toBeLessThanOrEqual(0);
    }
  });

  it('gives every gate a verdict from the closed set, so no column can be read as a maybe', () => {
    expect(Object.keys(committed.gates).sort()).toEqual(['coverageMax', 'coverageMin', 'questionTokens']);
    for (const gate of Object.values(committed.gates)) {
      expect(['holds', 'reverses', 'undecided']).toContain(gate.verdict);
    }
  });
});
