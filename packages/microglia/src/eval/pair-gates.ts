/**
 * The conditions a paired arm comparison is graded by, and which of them a planted arm owes.
 *
 * `l4-paired` states the treatment's hypothesis: the memory does not cost accuracy. It is the R45
 * revert rule read from `paired-verdict.ts`, and it blocks — a pair whose memory arm is significantly
 * worse is a lane that published a harm. `l4-effect-resolved` reports whether the pair can support the
 * sentence it prints, and does not block, because an unresolvable effect is a fact about the sample.
 * `l4-same-split` blocks: two arms scored on different tasks are not a pair.
 *
 * R153: until it, `l4-effect-resolved`'s predicate was `state !== 'UNRESOLVED'` while its criterion asked
 * for `|delta| >= minimum detectable difference`, and `state` is the R45 *cost bar* rather than a
 * resolution test — so a harm of any size above the bar passed a gate whose own sentence forbids it
 * (the audit record 34.197). The predicate is now the criterion: a pair may be quoted as a finding when it publishes
 * a direction **and** that direction is at least as large as the pair's resolution. A cost the revert rule
 * acts on is still a cost, and a row that says "resolved" about one is a row certifying what it never
 * checked.
 *
 * R57 added a third kind of arm and the first two conditions are not that arm's. A planted distractor
 * puts one authored rule in every pack *because* its registered hypothesis is that the rule costs
 * something: `near` predicts it breaks more episodes than it repairs, `adversarial` predicts it more
 * strongly, and `far`'s registration accepts either a small negative or a larger one. For those arms a
 * `HARM` verdict is the arm agreeing with its registration — the same shape as the memory-free control
 * being held to `published + 5pp` (the audit record 34.84's neighbour, 34.86), and the same repair: the condition
 * that does not belong to the arm is **omitted and the omission is recorded**, not weakened until the
 * arm goes green.
 *
 * What replaces them is not here. The distractor's price is read per episode by
 * `eval/verifiers/r57_readback.py` against the plant census and the paired ledger, which is the
 * reading R57 registered; a `pass^4` mean over 57 tasks could not carry it in either direction.
 *
 * `l4-same-split` stays for every arm, because it is a property of the two files on disk rather than a
 * hypothesis about either of them: an arm that dropped tasks leaves the pair incomparable whoever it is.
 *
 * R152 added a fourth that is neither: `l4-rotation-reconciles` compares the serving policy's declared reading
 * with the ids the same artefact's pack ledger carries. It grades no hypothesis and no arm, only whether the file
 * agrees with itself — which is the one thing a reader could not check, because the ledger was there and unread.
 *
 * Extracted out of `bin/l4-pair.ts` for the reason `sample-gates.ts` was extracted out of `bin/l4.ts`:
 * a `bin/` file is excluded from coverage, and these three gates have never had a test.
 */

import type { ValidityGate } from '@agentix-e/microglia/protocol';
import type { PairedVerdictState } from './paired-verdict.js';
import type { RotationReconciliation } from './serve-rotation.js';

export type PairGateInput = {
  /** What the pair established, from `pairedVerdict`. */
  readonly state: PairedVerdictState;
  /** The claim the verdict supports, when it supports one. */
  readonly claim: string | null;
  readonly deltaPp: number;
  readonly p: number;
  readonly paired: number;
  /** Served packs on the memory arm, which the revert rule's second branch reads. */
  readonly served: number;
  /** The pair's minimum detectable difference, or undefined when it cannot be estimated. */
  readonly detectablePp: number | undefined;
  readonly splitMatches: boolean;
  readonly onlyFirst: number;
  readonly onlySecond: number;
  /**
   * The distractor the memory arm planted, when it planted one.
   *
   * Read from the arm's own artefact rather than from the dispatch's environment, because the
   * artefact is what the pair is about: a directory filed under `near` that carries no plant census
   * is a control arm with a misleading name, and its pair should be graded as one.
   */
  readonly plantedArm?: string | undefined;
  /**
   * The interval the pair registered for its own delta, when it registered one.
   *
   * A control pair does not claim an effect, it claims a *band*: R101 registered `[−7.5, +2.5]pp`
   * around the reference arm and read −5.00pp, which is the arm agreeing with its registration.
   * Grading that with `l4-effect-resolved` asks a significance question the pair never posed — R101
   * came back `UNRESOLVED: |-5.00pp| against 24.27pp minimum detectable difference`, which is true
   * and is not a defect. When a band is present it replaces the resolution question rather than
   * sitting beside it, because two conditions on one gate is how a gate stops saying one thing.
   */
  readonly registeredBand?: { readonly loPp: number; readonly hiPp: number } | undefined;
  /**
   * Arm artefacts whose driver emitted fields the projection table has no decision for.
   *
   * A list of `{ arm, keys }`, empty or absent when every field was carried. R123's phase computed the
   * sidecar census and the arm record dropped it — the driver added both through a spread, which TypeScript
   * exempts from the excess-property check, so `PROJECTION` stayed "exhaustive" while the artefact lost two
   * fields that three readings depend on. This gate makes that a blocking failure rather than a discovery
   * made a round later by a reader comparing a log line with a JSON file.
   */
  readonly unprojected?: readonly { readonly arm: string; readonly keys: readonly string[] }[];
  /**
   * The serving policy's declared reading, reconciled against the arm's own pack ledger.
   *
   * Absent on every pair whose memory arm declared no policy, and on every arm that kept no id list — the two
   * cases where there is nothing to reconcile. R152 shipped a block built from a snapshot taken before the phase
   * (`requests: 0` beside a log line saying forty), and the artefact was the only file that could have said so:
   * the ledger was in the same file, unread. This is that reader, and it blocks, because an artefact that
   * contradicts its own evidence is a defect rather than a reading.
   */
  readonly rotationReconciled?: RotationReconciliation | undefined;
  /**
   * Whether the two arms were scored by one statistic, from `metric-parity.ts`.
   *
   * A whole gate rather than the two `k` values, because the module that decides what "the same metric"
   * means also decides when the question cannot be asked at all — an arm written before R120 states no
   * `k`, and the absence has to be recorded as an absence. Absent here means exactly that, and the pair
   * artefact's `protocol.kAbsent` carries the sentence.
   */
  readonly metricParity?: ValidityGate | undefined;
};

/** Whether an arm planted a distractor. `none` is the control arm's own name for planting nothing. */
function planted(arm: string | undefined): boolean {
  return arm !== undefined && arm !== '' && arm !== 'none';
}

export function pairGates(input: PairGateInput): readonly ValidityGate[] {
  const distractor = planted(input.plantedArm);
  const measured =
    `${input.deltaPp.toFixed(2)}pp (p=${input.p.toFixed(4)}, n=${input.paired}, ` +
    `${String(input.served)} served pack(s)): ${input.state}` +
    (distractor ? `, planted ${String(input.plantedArm)}` : '');
  // The resolution question, asked once for the row that reports it. A pair that could not estimate a
  // resolution has not resolved anything: `undefined` means "no discordant task, so no variance to estimate",
  // not "any effect would have shown". The audit record 34.197's draft wrote this as `detectablePp === undefined || …`,
  // and that disjunct is the one thing in the draft that would have let a pair certify a direction it never
  // measured — so it is dropped here, and the deviation is recorded in the same entry that asked for the fix.
  const resolves = input.detectablePp !== undefined && Math.abs(input.deltaPp) >= input.detectablePp;
  const resolution = input.detectablePp === undefined ? 'an unestimable' : `${input.detectablePp.toFixed(2)}pp`;
  const inBand =
    input.registeredBand !== undefined &&
    input.deltaPp >= input.registeredBand.loPp &&
    input.deltaPp <= input.registeredBand.hiPp;
  const effectActual =
    input.registeredBand !== undefined
      ? `${input.deltaPp.toFixed(2)}pp against the registered band ` +
        `[${input.registeredBand.loPp.toFixed(2)}, ${input.registeredBand.hiPp.toFixed(2)}]pp` +
        (inBand
          ? ''
          : ' — outside it, which is a finding about the arm rather than a defect in it')
      : input.state === 'UNRESOLVED'
        ? `UNRESOLVED: |${input.deltaPp.toFixed(2)}pp| against ${resolution} minimum detectable difference`
        : input.claim === null
          ? input.state
          : resolves
            ? input.claim
            : `${input.deltaPp.toFixed(2)}pp against ${resolution} minimum detectable difference — ` +
              `${input.claim}, which is a direction this pair cannot claim`;
  const effectPass = input.registeredBand === undefined ? input.state !== 'UNRESOLVED' && resolves : inBand;

  return [
    // The treatment's finding. Omitted for a distractor arm, whose `HARM` verdict is its registered
    // prediction — reported in the artefact's `comparison` and graded arm by arm by the readback.
    ...(distractor
      ? []
      : [
          {
            id: 'l4-paired',
            criterion: 'the memory does not cost accuracy: neither R45 revert branch fires',
            actual: measured,
            pass: input.state !== 'HARM',
            blocking: true,
          },
          {
            id: 'l4-effect-resolved',
            // The predicate, in words. The earlier text offered a disjunct — "or no direction is claimed" —
            // that the code has never implemented in either version, and a sentence a gate does not act on
            // is how the gate stopped saying one thing (the audit record 34.197). This one says only what is computed.
            criterion:
              input.registeredBand === undefined
                ? 'the pair may be quoted as a finding: it publishes a direction, and |delta| >= its own minimum detectable difference'
                : 'the pair landed inside the interval it registered before the dispatch, which is the only claim a control pair makes',
            actual: effectActual,
            // Non-blocking in both readings, and for the same reason: an effect the sample could not
            // resolve and a delta outside its registered band are facts about the arm, and R45's
            // revert rule is the gate that blocks a pair for costing accuracy.
            pass: effectPass,
            blocking: false,
          },
        ]),
    {
      id: 'l4-same-split',
      criterion: 'both arms scored exactly the same tasks',
      actual: `${String(input.onlyFirst)} only in first, ${String(input.onlySecond)} only in second`,
      pass: input.splitMatches,
      blocking: true,
    },
    {
      id: 'l4-projection-complete',
      criterion: 'every field either arm emitted reached its artefact',
      actual:
        input.unprojected === undefined || input.unprojected.length === 0
          ? 'both arms carried every field the driver emitted'
          : input.unprojected
              .map((entry) => `${entry.arm}: ${entry.keys.join(', ')}`)
              .join('; '),
      pass: input.unprojected === undefined || input.unprojected.length === 0,
      blocking: true,
    },
    {
      id: 'l4-rotation-reconciles',
      criterion:
        'the serving policy\'s declared reading is the reading the arm\'s own pack ledger accounts for',
      actual:
        input.rotationReconciled === undefined
          ? 'no policy declared, or no id list kept, so there is no reading to reconcile'
          : input.rotationReconciled.problems.length === 0
            ? `${input.rotationReconciled.checked.join(', ')} agree; ` +
              `${input.rotationReconciled.unchecked.join(', ')} cannot be reached from the ledger`
            : input.rotationReconciled.problems.join('; '),
      pass:
        input.rotationReconciled === undefined || input.rotationReconciled.problems.length === 0,
      blocking: true,
    },
    // R156: the metric the pair was scored at. Absent only when an arm could not state one, and the
    // sentence that says so lives in the artefact's protocol block rather than here — a gate that
    // printed its own absence would be a green row about a question nobody asked.
    ...(input.metricParity === undefined ? [] : [input.metricParity]),
  ];
}

/**
 * The sentence a pair artefact carries about why the treatment's conditions are absent.
 *
 * Undefined when the arm is the treatment, so a reader of any earlier artefact sees the shape it had.
 * A field that says "not planted" on every normal run would be a column nobody reads.
 */
export function plantedBarNote(arm: string | undefined): { readonly planted_arm: string } | undefined {
  return planted(arm) ? { planted_arm: String(arm) } : undefined;
}
