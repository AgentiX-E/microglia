/**
 * Three arms, two differences, one claim: the held pack against the ranked one.
 *
 * ## The decomposition
 *
 * Two questions have been run together in every τ² dispatch this project has paid for. `reference` is
 * τ²'s own agent with no store; `scaffold` is the wrapper over an empty one; `memory` is the wrapper over
 * a store, ranked per request. The four published contrasts are all differences of *pairs*, and the pair
 * every report quotes — `memory − reference` — is the sum of two mechanisms that move together:
 *
 * ```
 *   reference ──(held − reference)──▶ held ──(memory − held)──▶ memory
 *        └──────────────(memory − reference)──────────────────┘
 * ```
 *
 * - **knowledge** (`held − reference`) — what the store knows, with the ranking decision taken out. The
 *   held arm is served the same store as `memory` and answers with one pack, so the only thing that
 *   differs from `reference` is that the wrapper read something true about the task.
 * - **selection** (`memory − held`) — what re-ranking per request is worth over holding one answer. This
 *   is microglia's actual product ("which knowledge, at which moment"), and it has never been measured.
 * - **net** (`memory − reference`) — the number the project is sold on, kept because it is the one line a
 *   reader will quote and it must therefore be computable from the same three files.
 *
 * The decomposition is additive by construction — `net = knowledge + selection` in percentage points,
 * because all three are differences of one shared mean vector over one paired task set — and the residue is
 * carried beside them so a reader can add the three numbers up and find zero rather than take it on faith.
 * The check that matters is the task-set refusal below: with three different denominators the three deltas
 * would still add up, and mean nothing.
 *
 * ## What a contrast is allowed to say
 *
 * Each of the three is graded by `pairedVerdict` — the same HARM / BENEFIT / UNRESOLVED rule and the same
 * revert bar the two-arm readout uses, called rather than copied. Nothing about a three-arm grid relaxes
 * a bar: a `selection` benefit needs a positive delta, p < 0.05, and a delta at least as large as what the
 * pair could resolve, exactly as `memory − reference` does.
 *
 * ## Why the verdict travels as a state patch
 *
 * The reading is also written as the patch a presentation stream would carry (`state.hostArms`), because
 * "the product shows the measurement it was configured by" is a claim this repository makes and does not
 * get to make by assertion: a UI that renders a cycle's state delta can show the arm decomposition without
 * a second pipeline. `decodeAgUi` accepts the patch, and a test round-trips it rather than trusting this
 * paragraph.
 */
import { compareArms, type ArmComparison, type ArmTask } from './l4.js';
import { detectableDelta } from './detectable.js';
import { pairedVerdict, type PairedVerdict } from './paired-verdict.js';

/** One arm of the grid: the tasks it scored, and the packs it served. */
export type ThreeArmArm = {
  readonly name: string;
  readonly tasks: readonly ArmTask[];
  /**
   * Packs this arm actually served, which the HARM rule's -5pp branch needs: an arm whose packs were all
   * empty cannot have cost accuracy through its content, and the rule says so rather than guessing.
   */
  readonly servedPacks: number;
};

export type ThreeArmInput = {
  readonly reference: ThreeArmArm;
  readonly held: ThreeArmArm;
  readonly live: ThreeArmArm;
  /** Bootstrap seed for the paired interval. The same seed as the two-arm readout, so a pair matches. */
  readonly seed?: number;
  readonly resamples?: number;
};

export type ThreeArmContrast = {
  /** `right - left`, named so a reader never has to remember which arm came first. */
  readonly left: string;
  readonly right: string;
  readonly comparison: ArmComparison;
  /** The smallest effect this pair could have detected at 80% power, in points. */
  readonly detectablePp: number;
  readonly verdict: PairedVerdict;
};

export type ThreeArmReading = {
  /** `held − reference`: what the store knows. */
  readonly knowledge: ThreeArmContrast;
  /** `memory − held`: what ranking per request is worth. */
  readonly selection: ThreeArmContrast;
  /** `memory − reference`: the net the project is sold on. */
  readonly net: ThreeArmContrast;
  /** `knowledge + selection - net`, which must be zero. Carried so a reader can see the check. */
  readonly additivityPp: number;
  /**
   * The patch a `STATE_DELTA` carries: one `add` at `/hostArms`, whose value is the reading.
   *
   * Structurally AG-UI's `JsonPatch` and declared here rather than imported, because the layer order is
   * `protocol → core → sql → eval → browser → ui → node` and an eval module that reached up into `ui` would
   * be the one edge this repository's ledger forbids. The two shapes are held together by a test in
   * `packages/ui`, which is allowed to import downward and asserts that `decodeAgUi` merges this patch.
   */
  readonly stateDelta: readonly { readonly op: 'add'; readonly path: '/hostArms'; readonly value: StateReading }[];
};

export type StateReading = {
  /** Points, `right - left`, for each of the three contrasts. */
  readonly knowledgePp: number | null;
  readonly selectionPp: number | null;
  readonly netPp: number | null;
  /** Half-widths, so a reader sees the resolution beside the point estimate. */
  readonly knowledgeHalfWidthPp: number;
  readonly selectionHalfWidthPp: number;
  readonly netHalfWidthPp: number;
  /** `HARM` / `BENEFIT` / `UNRESOLVED` per contrast. */
  readonly knowledge: string;
  readonly selection: string;
  readonly net: string;
  /** Tasks every contrast was paired on. A grid whose arms scored different sets has no reading. */
  readonly paired: number;
};

/**
 * The power a contrast is readable at, from its own discordance.
 *
 * The same arithmetic `tau2DetectablePp` prices a two-arm pair with, called rather than restated. The
 * degenerate case is handled here: a pair with no discordant task has no variance to estimate, and
 * `detectableDelta` answers `Infinity` there — which `pairedVerdict` accepts and a zero would not.
 */
function detectableOf(comparison: ArmComparison): number {
  // `paired` is at least one by the time this is called: `threeArmReading` refuses an empty arm and a grid
  // whose arms scored different tasks, so a division by zero here would be a guard for a state the caller
  // cannot reach — and an unreachable branch in a file a coverage gate reads is a line nobody can test.
  const discordance = (comparison.lost + comparison.gained) / comparison.paired;
  const value = detectableDelta(comparison.paired, discordance) * 100;
  return Number.isFinite(value) ? value : Number.POSITIVE_INFINITY;
}

function contrastOf(left: ThreeArmArm, right: ThreeArmArm, options: Required<Pick<ThreeArmInput, 'seed' | 'resamples'>>): ThreeArmContrast {
  const comparison = compareArms(left.tasks, right.tasks, options.seed, options.resamples);
  const detectablePp = detectableOf(comparison);
  return {
    left: left.name,
    right: right.name,
    comparison,
    detectablePp,
    verdict: pairedVerdict({
      deltaPp: comparison.deltaPp,
      p: comparison.p,
      paired: comparison.paired,
      servedPacks: right.servedPacks,
      detectablePp,
      // The interval travels into the verdict, because R309's amended revert rule reads it: a below-bar
      // delta that the pair's own interval still straddles zero is a reading, not a revert.
      ciHighPp: comparison.ciHighPp,
    }),
  };
}

/**
 * Grade the grid, and refuse a grid that cannot be a decomposition.
 *
 * The refusals are the reason this is a function rather than three calls at a call site:
 *
 *  - The three arms must have scored the **same task set**. A paired test on the intersection hides the
 *    difference, and the decomposition would then be arithmetic over three different denominators — a
 *    number that adds up and means nothing.
 *  - The arms must be **named** distinctly: two files labelled `memory` would make `selection` a contrast
 *    of an arm against itself and report exactly zero, which reads as "ranking is worth nothing".
 */
export function threeArmReading(input: ThreeArmInput): ThreeArmReading {
  for (const arm of [input.reference, input.held, input.live]) {
    if (arm.tasks.length === 0) {
      throw new Error(`'${arm.name}' scored no tasks: a reading over an empty arm has no denominator`);
    }
  }
  const names = [input.reference.name, input.held.name, input.live.name];
  if (new Set(names).size !== names.length) {
    throw new Error(`the three arms must be named distinctly, read ${names.join(', ')}`);
  }
  const ids = (arm: ThreeArmArm): string => [...arm.tasks.map((task) => task.id)].sort().join(',');
  const referenceIds = ids(input.reference);
  for (const arm of [input.held, input.live]) {
    if (ids(arm) !== referenceIds) {
      throw new Error(
        `'${arm.name}' did not score the same tasks as '${input.reference.name}': a decomposition over ` +
          'three different denominators adds up and means nothing',
      );
    }
  }
  const options = { seed: input.seed ?? 7, resamples: input.resamples ?? 10_000 };
  const knowledge = contrastOf(input.reference, input.held, options);
  const selection = contrastOf(input.held, input.live, options);
  const net = contrastOf(input.reference, input.live, options);

  // Reported rather than asserted, and the difference matters. Three differences of one shared mean vector,
  // over one task set, add exactly: the residue is zero by construction, so a throw here would be a branch
  // no input can reach — and an unreachable guard in a file a coverage gate reads is a line nobody can test.
  // What is load-bearing is the task-set refusal above, which is what makes the means shared; this number is
  // the reader's own check on that, printed beside the deltas it is the sum of.
  const additivityPp = knowledge.comparison.deltaPp + selection.comparison.deltaPp - net.comparison.deltaPp;

  return {
    knowledge,
    selection,
    net,
    additivityPp,
    stateDelta: [
      {
        op: 'add',
        path: '/hostArms',
        value: {
          knowledgePp: knowledge.comparison.deltaPp,
          selectionPp: selection.comparison.deltaPp,
          netPp: net.comparison.deltaPp,
          knowledgeHalfWidthPp: halfWidthOf(knowledge.comparison),
          selectionHalfWidthPp: halfWidthOf(selection.comparison),
          netHalfWidthPp: halfWidthOf(net.comparison),
          knowledge: knowledge.verdict.state,
          selection: selection.verdict.state,
          net: net.verdict.state,
          paired: net.comparison.paired,
        },
      },
    ],
  };
}

/**
 * The interval's half-width, in points.
 *
 * Finite for every grid this reading accepts: the percentile bootstrap over at least one paired task
 * returns two finite percentiles, including the degenerate no-discordance case, which returns both at zero.
 * So there is no `null` branch here — a field that could be either `null` or a number would make a reader
 * check for two absences (unmeasured, infinite) where the instrument has one.
 */
function halfWidthOf(comparison: ArmComparison): number {
  return (comparison.ciHighPp - comparison.ciLowPp) / 2;
}
