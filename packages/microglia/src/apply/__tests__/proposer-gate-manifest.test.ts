/**
 * R301b — three readers of the twenty-fifth gate's pack fields, compared field by field.
 *
 * `proposer-value-manifest.test.ts` pins the ladder: the product's `proposerValue`, the independent Python reader
 * and `eval/manifests/proposer-value.json` agree about a set's verdict and price. It cannot pin what the *pack*
 * publishes, because two of the six fields a pack records are not the ladder's — how many candidates the gate was
 * asked about, and how many it withheld.
 *
 * `eval/manifests/proposer-gate.json` is derived by `eval/tools/proposer_gate.py` from `eval/fixtures/proposer-gate.json`
 * (the set each case hands over, plus the ladder's signals). This test derives the same reading with the product's own
 * `proposerArmValue` + `proposerGateReadingOf` and compares every field. If the product and the evaluation ever
 * disagree about a withholding, an arm, or which count the gate priced, exactly one of the two readers fails.
 *
 * The fixture also carries the two arms the gate is measured against (`blind`, `floor`), so the readback states what
 * the value signals and the thresholds each buy rather than asserting that the gate is worth having.
 *
 * Every field is an integer, a string or a boolean, so there is no float comparison here, and no model was called.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

import type { ProposerGateVerdict } from '../../protocol/index.js';
import {
  PROPOSER_ARMS,
  PROPOSER_VERDICTS,
  proposerArmValue,
  proposerGateReadingOf,
  type ProposerArm,
  type ProposerValueInput,
} from '../proposer-value.js';

const ROOT = process.cwd() + '/';

type Signals = {
  readonly fragmentationMilli: number;
  readonly witnessMilli: number;
  readonly chainedShareMilli: number;
  readonly unitCostMicros: number;
  readonly budgetMicros: number;
};
type Case = { readonly id: string; readonly candidates: number; readonly signals: Signals; readonly note?: string };
type ArmReading = { readonly verdict: ProposerGateVerdict; readonly withheld: number; readonly survives: boolean };
type Expected = {
  readonly id: string;
  readonly candidates: number;
  readonly proposerGate: {
    readonly verdict: ProposerGateVerdict;
    readonly reason: string;
    readonly decidingSignal: string;
    readonly estimatedCostMicros: number;
    readonly candidates: number;
    readonly withheld: number;
  };
  readonly arms: Record<ProposerArm, ArmReading>;
};

const fixture = JSON.parse(readFileSync(`${ROOT}eval/fixtures/proposer-gate.json`, 'utf8')) as {
  schema: string;
  cases: Case[];
};
const manifest = JSON.parse(readFileSync(`${ROOT}eval/manifests/proposer-gate.json`, 'utf8')) as {
  schema: string;
  fixtureSchema: string;
  cases: { id: string; expected: Expected }[];
};

/**
 * The ladder input a case implies. The candidate count comes from the set the pack hands over, so a case cannot
 * certify the gate pricing a count it was not given.
 */
const ladderInput = (entry: Case): ProposerValueInput => ({
  id: entry.id,
  candidateCount: entry.candidates,
  ...entry.signals,
});

/** What one arm does to the set, through the product's own reading. */
const armReading = (entry: Case, arm: ProposerArm): ArmReading => {
  const value = proposerArmValue(ladderInput(entry), arm);
  const reading = proposerGateReadingOf(entry.candidates, value);
  return { verdict: reading.verdict, withheld: reading.withheld, survives: reading.withheld === 0 };
};

describe('R301b product-reader agreement', () => {
  it('the manifest describes the same fixture', () => {
    expect(manifest.fixtureSchema).toBe(fixture.schema);
    expect(manifest.cases).toHaveLength(fixture.cases.length);
    expect(manifest.cases.map((entry) => entry.id)).toEqual(fixture.cases.map((entry) => entry.id));
  });

  it('every verdict the ladder can reach is exercised by the fixture', () => {
    const verdicts = new Set(manifest.cases.map((entry) => entry.expected.proposerGate.verdict));
    expect([...verdicts].sort()).toEqual([...PROPOSER_VERDICTS].sort());
  });

  it('the product derives every published field, case by case', () => {
    for (const [index, entry] of fixture.cases.entries()) {
      const expected = manifest.cases[index]?.expected;
      expect(expected).toBeDefined();
      const value = proposerArmValue(ladderInput(entry), 'full');
      const reading = proposerGateReadingOf(entry.candidates, value);
      expect(reading).toEqual(expected?.proposerGate);
    }
  });

  it('the product derives every arm, case by case', () => {
    for (const [index, entry] of fixture.cases.entries()) {
      const expected = manifest.cases[index]?.expected;
      for (const arm of PROPOSER_ARMS) {
        expect(armReading(entry, arm)).toEqual(expected?.arms[arm]);
      }
    }
  });
});

describe('R301b the laws the manifest certifies', () => {
  const readings = manifest.cases.map((entry) => entry.expected);

  it('withholding is the whole set or nothing, never a subset', () => {
    for (const expected of readings) {
      for (const arm of PROPOSER_ARMS) {
        const reading = expected.arms[arm];
        expect([0, expected.candidates]).toContain(reading.withheld);
        const withheldByVerdict = reading.verdict === 'abstain' || reading.verdict === 'reject';
        expect(reading.withheld).toBe(withheldByVerdict ? expected.candidates : 0);
        expect(reading.survives).toBe(reading.withheld === 0);
      }
    }
  });

  it('withholding is nested full >= blind >= floor = 0', () => {
    // Muting a signal can only remove firing rungs, so no arm may withhold less than the one above it and the
    // threshold-free arm withholds nothing. A gate whose arms crossed would not be measuring the same ladder.
    for (const expected of readings) {
      const [full, blind, floor] = PROPOSER_ARMS.map((arm) => expected.arms[arm].withheld);
      expect(full).toBeGreaterThanOrEqual(blind ?? -1);
      expect(blind).toBeGreaterThanOrEqual(floor ?? -1);
      expect(floor).toBe(0);
    }
  });

  it('an empty set is refused without withholding anything', () => {
    // The one case where "refused" and "withheld" disagree: there was nothing to withhold. A reader that treated
    // them as one boolean would report a gate that emptied a set that was already empty.
    const empty = readings.filter((expected) => expected.candidates === 0);
    expect(empty.length).toBeGreaterThan(0);
    for (const expected of empty) {
      expect(expected.proposerGate.verdict).toBe('reject');
      expect(expected.proposerGate.withheld).toBe(0);
    }
  });

  it('both arms change at least one case, and blind still prices the set', () => {
    // Measurability, not decoration: an arm that changed nothing would say the thing it removes costs nothing,
    // and an arm that changed everything would say the other signals decide nothing.
    const blindDiffers = readings.filter(
      (expected) => expected.arms.blind.withheld !== expected.arms.full.withheld,
    );
    const floorDiffers = readings.filter(
      (expected) => expected.arms.floor.withheld !== expected.arms.blind.withheld,
    );
    const blindAgrees = readings.filter(
      (expected) => expected.arms.blind.verdict === expected.arms.full.verdict,
    );
    expect(blindDiffers.length).toBeGreaterThan(0);
    expect(floorDiffers.length).toBeGreaterThan(0);
    expect(blindAgrees.length).toBeGreaterThan(0);
  });

  it('counts what each arm withholds over the certified corpus', () => {
    // The readback the two arms exist for, as integers rather than adjectives.
    const total = (arm: ProposerArm): number =>
      readings.reduce((sum, expected) => sum + expected.arms[arm].withheld, 0);
    const withheld = { full: total('full'), blind: total('blind'), floor: total('floor') };
    expect(withheld.floor).toBe(0);
    expect(withheld.full).toBeGreaterThan(withheld.blind);
    expect(withheld.blind).toBeGreaterThan(0);
  });
});

describe('R301b the count the gate priced is the count it was given', () => {
  it('a mis-priced case is impossible to certify', () => {
    // The fixture declares the set size once and the readers derive the ladder's count from it, so the only way to
    // disagree is a manifest that was edited by hand.
    for (const [index, entry] of fixture.cases.entries()) {
      const expected = manifest.cases[index]?.expected;
      expect(expected?.proposerGate.candidates).toBe(entry.candidates);
      expect(expected?.proposerGate.candidates).toBe(entry.signals ? ladderInput(entry).candidateCount : -1);
    }
  });

  it('the pack reading and the ladder agree about the price', () => {
    for (const [index, entry] of fixture.cases.entries()) {
      const expected = manifest.cases[index]?.expected;
      const value = proposerArmValue(ladderInput(entry), 'full');
      expect(expected?.proposerGate.estimatedCostMicros).toBe(
        entry.candidates * entry.signals.unitCostMicros,
      );
      expect(expected?.proposerGate.estimatedCostMicros).toBe(value.estimatedCostMicros);
    }
  });
});
