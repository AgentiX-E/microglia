import { describe, expect, it } from 'vitest';
import { pairGates, plantedBarNote, type PairGateInput } from '../pair-gates.js';

/**
 * The pair gates belong to the arm whose hypothesis they state.
 *
 * R57's `far` arm measured `pass^4` 0.5789 against a published 0.575 with a paired ledger of nine
 * broken and nine repaired episodes — net zero — and the L4 step concluded `failure` because the
 * treatment's published bar was applied to a distractor. The sample gates were repaired for that; the
 * second place the same bar lives is here, where `l4-paired` would fail a planted arm the moment its
 * registered prediction (harm) came true, and where `l4-effect-resolved` would grade a claim the arm
 * never makes.
 */

const treatment: PairGateInput = {
  state: 'BENEFIT',
  claim: '+5.26pp, above a 4.00pp minimum detectable difference',
  deltaPp: 5.26,
  p: 0.031,
  paired: 57,
  served: 57,
  detectablePp: 4,
  splitMatches: true,
  onlyFirst: 0,
  onlySecond: 0,
};

function ids(gates: readonly { id: string }[]): string[] {
  return gates.map((gate) => gate.id);
}

describe('a treatment pair', () => {
  it('carries the finding gate and the resolution report', () => {
    const gates = pairGates(treatment);
    expect(ids(gates)).toEqual([
      'l4-paired',
      'l4-effect-resolved',
      'l4-same-split',
      'l4-projection-complete',
      'l4-rotation-reconciles',
    ]);
    expect(gates.every((gate) => gate.pass)).toBe(true);
  });

  it('blocks when the memory cost accuracy', () => {
    // The finding gate is the R45 revert rule: a significant negative delta is a harm, and a lane that
    // published one has published the thing the rule exists to stop.
    const gates = pairGates({ ...treatment, state: 'HARM', deltaPp: -8, p: 0.002 });
    const paired = gates.find((gate) => gate.id === 'l4-paired');
    expect(paired?.pass).toBe(false);
    expect(paired?.blocking).toBe(true);
  });

  it('reports an unresolvable pair without blocking on it', () => {
    // An unresolvable effect is a fact about the sample, and `V5-resolution` already blocks on it from
    // the protocol's side; a second blocking copy would print the same red line twice.
    const gates = pairGates({
      ...treatment,
      state: 'UNRESOLVED',
      claim: null,
      deltaPp: 1.02,
      detectablePp: 14.59,
    });
    const resolved = gates.find((gate) => gate.id === 'l4-effect-resolved');
    expect(resolved?.pass).toBe(false);
    expect(resolved?.blocking).toBe(false);
    expect(resolved?.actual).toContain('14.59pp');
  });

  it('says an unestimable resolution is unestimable rather than printing NaN', () => {
    const gates = pairGates({
      ...treatment,
      state: 'UNRESOLVED',
      claim: null,
      detectablePp: undefined,
    });
    expect(gates.find((gate) => gate.id === 'l4-effect-resolved')?.actual).toContain('an unestimable');
  });

  it('falls back to the state when a resolved verdict carries no sentence', () => {
    // A verdict that reports a direction but composes no claim still has to fill the `actual` field:
    // an empty one reads as a gate that measured nothing.
    const gates = pairGates({ ...treatment, claim: null });
    expect(gates.find((gate) => gate.id === 'l4-effect-resolved')?.actual).toBe('BENEFIT');
  });

  it('refuses an arm that dropped a field, because an incomplete artefact still looks complete', () => {
    // R123 computed the sidecar census and the turn census, printed both, and carried neither: the driver
    // added them through a spread, which TypeScript exempts from the excess-property check, so the
    // exhaustiveness of `PROJECTION` held while two fields three readings depend on went missing.
    const gates = pairGates({
      ...treatment,
      unprojected: [{ arm: 'memory', keys: ['memory', 'turnCensus'] }],
    });
    const gate = gates.find((entry) => entry.id === 'l4-projection-complete');
    expect(gate?.pass).toBe(false);
    expect(gate?.blocking).toBe(true);
    expect(gate?.actual).toBe('memory: memory, turnCensus');
    // And absent, not empty, when both arms carried everything: a pair with nothing to report must not carry
    // a sentence that reads as a defect.
    expect(pairGates(treatment).find((entry) => entry.id === 'l4-projection-complete')?.pass).toBe(true);
  });

  it('refuses an artefact that contradicts the ledger filed beside it', () => {
    // R152's block was built from a snapshot taken before the phase, so it reported `requests: 0`, `renders: 0`
    // and `maxRenders: 0` while the same file's pack ledger held forty requests and forty renders. Nothing
    // compared the two, and the artefact is the file that survives — this is the comparison, and it blocks.
    const gates = pairGates({
      ...treatment,
      rotationReconciled: {
        checked: ['requests', 'renders', 'distinct', 'maxRenders'],
        unchecked: ['mode', 'cap', 'servable'],
        problems: ['requests: the block says 0, the ledger accounts for 40'],
      },
    });
    const gate = gates.find((entry) => entry.id === 'l4-rotation-reconciles');
    expect(gate?.pass).toBe(false);
    expect(gate?.blocking).toBe(true);
    expect(gate?.actual).toBe('requests: the block says 0, the ledger accounts for 40');
  });

  it('says which fields the ledger could not reach rather than calling them agreement', () => {
    const gates = pairGates({
      ...treatment,
      rotationReconciled: {
        checked: ['requests', 'renders'],
        unchecked: ['mode', 'cap', 'servable'],
        problems: [],
      },
    });
    const gate = gates.find((entry) => entry.id === 'l4-rotation-reconciles');
    expect(gate?.pass).toBe(true);
    // The policy is unreachable from any ledger, and the sentence says so: a gate that printed "all agree"
    // would be claiming the one field it cannot see.
    expect(gate?.actual).toBe(
      'requests, renders agree; mode, cap, servable cannot be reached from the ledger',
    );
    // And absent on a pair whose arm declared no policy, where there is nothing to reconcile.
    expect(
      pairGates(treatment).find((entry) => entry.id === 'l4-rotation-reconciles')?.actual,
    ).toBe('no policy declared, or no id list kept, so there is no reading to reconcile');
  });

  it('always grades the split, because a pair on two splits is not a pair', () => {
    const gates = pairGates({ ...treatment, splitMatches: false, onlyFirst: 3, onlySecond: 1 });
    const split = gates.find((gate) => gate.id === 'l4-same-split');
    expect(split?.pass).toBe(false);
    expect(split?.blocking).toBe(true);
    expect(split?.actual).toBe('3 only in first, 1 only in second');
  });
});

describe('a control pair grades the band it registered, not a significance it never claimed', () => {
  /**
   * R101's pair, as it was reported.
   *
   * The scaffold arm read 0.700 against the reference arm's 0.750 — −5.00pp — and the registration
   * had withheld a band of `[−7.5, +2.5]pp` around zero before the dispatch. `l4-effect-resolved`
   * graded it `UNRESOLVED: |-5.00pp| against 24.27pp minimum detectable difference`, which is true,
   * and is not the question the arm was bought to answer (§34.128).
   */
  const control: PairGateInput = {
    state: 'UNRESOLVED',
    claim: null,
    deltaPp: -5,
    p: 0.7744,
    paired: 40,
    served: 0,
    detectablePp: 24.27,
    splitMatches: true,
    onlyFirst: 0,
    onlySecond: 0,
    registeredBand: { loPp: -7.5, hiPp: 2.5 },
  };

  it('passes a delta inside the registered interval, though the sample cannot resolve it', () => {
    const resolved = pairGates(control).find((gate) => gate.id === 'l4-effect-resolved');
    expect(resolved?.pass).toBe(true);
    // Non-blocking still: a band is a prediction, and missing it is a finding rather than a defect.
    expect(resolved?.blocking).toBe(false);
    expect(resolved?.actual).toBe('-5.00pp against the registered band [-7.50, 2.50]pp');
  });

  it('fails a delta outside the interval, and says which side of the finding it is', () => {
    const resolved = pairGates({ ...control, deltaPp: -12, state: 'HARM' }).find(
      (gate) => gate.id === 'l4-effect-resolved',
    );
    expect(resolved?.pass).toBe(false);
    expect(resolved?.actual).toContain('outside it, which is a finding about the arm');
  });

  it('replaces the resolution question rather than sitting beside it', () => {
    // One gate states one thing. With a band present the sentence is about the band, and the minimum
    // detectable difference does not appear — a reader cannot then mistake the band for a second,
    // laxer test of the same claim.
    const resolved = pairGates(control).find((gate) => gate.id === 'l4-effect-resolved');
    expect(resolved?.actual).not.toContain('24.27pp');
    expect(resolved?.criterion).toContain('registered before the dispatch');
  });

  it('leaves every pair that registered no band exactly as it read before', () => {
    expect(pairGates(treatment).find((gate) => gate.id === 'l4-effect-resolved')?.criterion).toContain(
      'may be quoted as a finding',
    );
    expect(pairGates({ ...control, registeredBand: undefined }).find((gate) => gate.id === 'l4-effect-resolved')?.pass).toBe(
      false,
    );
  });
});

describe('the resolution row grades the sentence it prints', () => {
  // The audit record 34.197: the predicate was `state !== 'UNRESOLVED'` and `state` is the R45 **cost bar**, so a
  // harm of any size above the bar passed a gate whose own criterion asked for `|delta| >= resolution`.
  // R152c's artefact is the instance: `l4-effect-resolved True` at −7.50pp against 23.23pp, one line
  // under a red `V5-resolution` that said the same number could not be resolved.
  it('refuses to certify a cost the pair cannot resolve, which is the branch it used to hide', () => {
    const gates = pairGates({
      ...treatment,
      claim: 'the memory costs accuracy: -7.50pp',
      state: 'HARM',
      deltaPp: -7.5,
      p: 0.5488,
      detectablePp: 23.23,
    });
    const resolved = gates.find((gate) => gate.id === 'l4-effect-resolved');
    expect(resolved?.pass).toBe(false);
    // Non-blocking still: R45's revert rule is the gate that blocks a pair for costing accuracy, and a
    // second red line for the same reading teaches readers to ignore red (the audit record 34.86's class).
    expect(resolved?.blocking).toBe(false);
    expect(resolved?.actual).toBe(
      '-7.50pp against 23.23pp minimum detectable difference — ' +
        'the memory costs accuracy: -7.50pp, which is a direction this pair cannot claim',
    );
    expect(resolved?.actual).not.toContain('True');
  });

  it('certifies a benefit that clears its own resolution, which is the branch it already had', () => {
    const resolved = pairGates(treatment).find((gate) => gate.id === 'l4-effect-resolved');
    expect(resolved?.pass).toBe(true);
    expect(resolved?.actual).toBe(treatment.claim);
  });

  it('refuses a pair that could not estimate a resolution at all', () => {
    // `undefined` is "no discordant task, so no variance to estimate", not "any effect would have shown".
    // The audit record 34.197's draft predicate treated it as resolving; a pair that measured nothing cannot certify
    // a direction, so the disjunct is dropped and this case pins the drop.
    const gates = pairGates({ ...treatment, state: 'HARM', deltaPp: -6, detectablePp: undefined });
    const resolved = gates.find((gate) => gate.id === 'l4-effect-resolved');
    expect(resolved?.pass).toBe(false);
    expect(resolved?.actual).toContain('an unestimable minimum detectable difference');
  });

  it('keeps the band reading whole when a band is registered, resolution irrelevant', () => {
    // A control pair claims a band rather than an effect, so `|delta| < resolution` is not a defect there
    // and the resolution half of the predicate must not reach it.
    const gates = pairGates({
      ...treatment,
      state: 'UNRESOLVED',
      claim: null,
      deltaPp: -5,
      detectablePp: 24.27,
      registeredBand: { loPp: -7.5, hiPp: 2.5 },
    });
    const resolved = gates.find((gate) => gate.id === 'l4-effect-resolved');
    expect(resolved?.pass).toBe(true);
    expect(resolved?.actual).toBe('-5.00pp against the registered band [-7.50, 2.50]pp');
  });
});

describe('a planted distractor pair', () => {
  const planted: PairGateInput = { ...treatment, plantedArm: 'near', state: 'HARM', deltaPp: -3.5 };

  it('drops the treatment bar, whose hypothesis is not this arm`s', () => {
    // `near` predicts it breaks more episodes than it repairs. A pair verdict of `HARM` is that
    // prediction confirmed, and the gate that reads it as a defect would turn the arm being right into
    // a red job — the seventh instance of one defect class (the audit record 34.86).
    expect(ids(pairGates(planted))).toEqual([
      'l4-same-split',
      'l4-projection-complete',
      'l4-rotation-reconciles',
    ]);
  });

  it('keeps the split gate, which is about the two files rather than about either arm', () => {
    const gates = pairGates({ ...planted, splitMatches: false });
    expect(gates.find((gate) => gate.id === 'l4-same-split')?.pass).toBe(false);
  });

  it('names the distractor in the note the artefact carries, so the omission has a reason', () => {
    expect(plantedBarNote('near')).toEqual({ planted_arm: 'near' });
    // Undefined for the treatment: a field that said "not planted" on every normal run is a column
    // nobody reads, and every artefact before R57 would grow one.
    expect(plantedBarNote(undefined)).toBeUndefined();
    // `none` is the control arm's own name for planting nothing, and the census writes it.
    expect(plantedBarNote('none')).toBeUndefined();
    expect(plantedBarNote('')).toBeUndefined();
  });

  it('still reports the verdict it measured, in the artefact rather than in a gate', () => {
    // The gate is omitted; the number is not. `comparison` and `verdict` are written either way, and
    // `r57_readback.py` grades the plant census and the ledger from them.
    expect(pairGates(planted).some((gate) => gate.id === 'l4-paired')).toBe(false);
  });
});

describe('the metric row', () => {
  it('carries the gate it is given, and nothing when it is given nothing', () => {
    // The gate itself is `metric-parity.ts`'s to build; this only has to publish it in the table, and to
    // stay silent when there is no level to grade — an absent row is not a green one.
    const baseline = ids(pairGates(treatment));
    expect(baseline).not.toContain('l4-same-k');
    const gate = {
      id: 'l4-same-k',
      criterion: 'both arms were scored by one statistic',
      actual: 'first at k = 1, second at k = 4',
      pass: false,
      blocking: true,
    };
    const withMetric = pairGates({ ...treatment, metricParity: gate });
    expect(ids(withMetric)).toContain('l4-same-k');
    expect(withMetric.find((row) => row.id === 'l4-same-k')).toEqual(gate);
  });
});
