/**
 * Pool the folds of a cross-fit into one three-arm reading.
 *
 * A single τ² retail fold answers 40 tasks (or 74 in the reversed direction) from a store that never
 * saw them. The benchmark publishes 114 tasks, so the board-scale sample is the two directions read
 * together: each task is answered exactly once by a memory that never trained on it, and the two
 * halves tile the corpus. Pooling is where a cross-fit can go wrong without failing — a duplicated
 * task inflates n, a leaked task flatters the delta, a fold that cannot say what it learned cannot be
 * checked for either — so the refusals are the function, and the arithmetic is the last step.
 *
 * The arithmetic is not re-derived: each fold and the pool are handed to `threeArmReading`, the same
 * function every R307–R314 grid calls, so a cross-fit contrast has the same interval, p-value,
 * detectable difference and verdict as a single grid. The pool adds only the census a cross-fit needs
 * to be read as one: how many tasks the corpus holds, how many were answered, how many were learned
 * from, how many were seen by no fold at all, and whether the folds agree on the direction of each
 * contrast (a pooled effect of two opposite folds is an average, not a finding).
 */
import type { ArmTask } from './l4.js';
import {
  threeArmReading,
  type ThreeArmArm,
  type ThreeArmContrast,
} from './three-arm.js';
import type { PairedVerdict } from './paired-verdict.js';

/** One fold of a cross-fit: the store's learned half, the answered half and the three arms. */
export type CrossfitArmGrid = {
  readonly label: string;
  /** The tasks the store learned from in this fold (the benchmark split's train half). */
  readonly learned: readonly string[];
  readonly reference: ThreeArmArm;
  readonly held: ThreeArmArm;
  readonly live: ThreeArmArm;
};

/** One contrast in a form that survives a JSON record and reads the same for a fold and a pool. */
export type CrossfitArmContrast = {
  readonly deltaPp: number;
  readonly ciLowPp: number;
  readonly ciHighPp: number;
  readonly p: number;
  readonly lost: number;
  readonly gained: number;
  readonly paired: number;
  readonly detectablePp: number;
  readonly verdict: PairedVerdict;
};

export type CrossfitArmFoldReading = {
  readonly label: string;
  readonly tasks: number;
  readonly served: { readonly held: number; readonly live: number };
  readonly knowledge: CrossfitArmContrast;
  readonly selection: CrossfitArmContrast;
  readonly net: CrossfitArmContrast;
};

export type CrossfitArmReading = {
  readonly folds: readonly CrossfitArmFoldReading[];
  /** Tasks answered across all folds, which must equal `universe` for a complete cross-fit. */
  readonly tasks: number;
  /** Tasks in the corpus both folds describe (learned ∪ answered in one fold). */
  readonly universe: number;
  readonly complete: boolean;
  /** Distinct tasks any fold learned from. */
  readonly learned: number;
  /** Answered tasks no fold ever learned from. */
  readonly unseen: number;
  readonly knowledge: CrossfitArmContrast;
  readonly selection: CrossfitArmContrast;
  readonly net: CrossfitArmContrast;
  /** knowledge + selection - net, carried so a reader can see the decomposition adds to zero. */
  readonly additivityPp: number;
  readonly agreeInSign: {
    readonly knowledge: boolean;
    readonly selection: boolean;
    readonly net: boolean;
  };
};

export type CrossfitArmOptions = {
  readonly seed?: number;
  readonly resamples?: number;
};

/** The first few ids of a list, with the rest counted rather than printed. */
function elide(ids: readonly string[]): string {
  const shown = ids.slice(0, 5).join(', ');
  return ids.length > 5 ? `${shown}, and ${String(ids.length - 5)} more` : shown;
}

function idsOf(tasks: readonly ArmTask[]): string[] {
  return tasks.map((task) => task.id).sort();
}

function sameSet(left: readonly string[], right: readonly string[]): boolean {
  return left.length === right.length && left.every((id, index) => id === right[index]);
}

function contrastOf(entry: ThreeArmContrast): CrossfitArmContrast {
  const comparison = entry.comparison;
  return {
    deltaPp: comparison.deltaPp,
    ciLowPp: comparison.ciLowPp,
    ciHighPp: comparison.ciHighPp,
    p: comparison.p,
    lost: comparison.lost,
    gained: comparison.gained,
    paired: comparison.paired,
    detectablePp: entry.detectablePp,
    verdict: entry.verdict,
  };
}

function agreesInSign(values: readonly number[]): boolean {
  return values.every((value) => value >= 0) || values.every((value) => value <= 0);
}

function armByName(fold: CrossfitArmGrid): void {
  const names = [fold.reference.name, fold.held.name, fold.live.name];
  if (names[0] !== 'reference' || names[1] !== 'held' || names[2] !== 'live') {
    throw new Error(
      `a cross-fit fold needs arms named reference, held and live, read ${names.join(', ')}`,
    );
  }
}

export function crossfitArmReading(
  folds: readonly CrossfitArmGrid[],
  options: CrossfitArmOptions = {},
): CrossfitArmReading {
  if (folds.length < 2) {
    throw new Error(
      `a cross-fit needs at least two folds, read ${String(folds.length)}: one fold answers only its own half`,
    );
  }
  const labels = folds.map((fold) => fold.label);
  if (new Set(labels).size !== labels.length) {
    throw new Error(`fold labels must be distinct, read ${labels.join(', ')}`);
  }
  const resolved = { seed: options.seed ?? 7, resamples: options.resamples ?? 10_000 };

  const evaluatedBy = new Map<string, string>();
  const learnedBy = new Set<string>();
  const overlap: string[] = [];
  let corpus: string[] | undefined;
  let baseLabel = '';

  for (const fold of folds) {
    armByName(fold);
    if (!Array.isArray(fold.learned)) {
      throw new Error(`fold '${fold.label}' does not say what it learned from`);
    }
    const testIds = idsOf(fold.reference.tasks);
    const duplicate = testIds.find((id, index) => index > 0 && id === testIds[index - 1]);
    if (duplicate !== undefined) {
      throw new Error(`fold '${fold.label}' lists task '${duplicate}' more than once`);
    }
    const learned = new Set(fold.learned);
    const leaked = testIds.filter((id) => learned.has(id));
    if (leaked.length > 0) {
      throw new Error(
        `fold '${fold.label}' evaluates ${String(leaked.length)} task(s) its store learned from: ` +
          `${elide(leaked)} — that is the leak the cross-fit exists to exclude, and it is the expensive ` +
          'kind of wrong: the number comes out better than the truth rather than failing',
      );
    }
    for (const id of testIds) {
      const previous = evaluatedBy.get(id);
      if (previous !== undefined) overlap.push(`${id} (${previous}, ${fold.label})`);
      evaluatedBy.set(id, fold.label);
    }
    for (const id of fold.learned) learnedBy.add(id);
    const foldCorpus = [...new Set([...fold.learned, ...testIds])].sort();
    if (corpus === undefined) {
      corpus = foldCorpus;
      baseLabel = fold.label;
    } else if (!sameSet(corpus, foldCorpus)) {
      throw new Error(
        `fold '${fold.label}' describes a different corpus than '${baseLabel}' ` +
          `(${String(foldCorpus.length)} against ${String(corpus.length)} task(s))`,
      );
    }
  }
  if (overlap.length > 0) {
    throw new Error(
      `the same task is evaluated in two folds: ${elide(overlap.sort())} — every task is answered once, ` +
        'by the memory that did not train on it; a task answered twice inflates the sample and narrows ' +
        'the interval in the direction that flatters the result',
    );
  }

  const foldsReading: CrossfitArmFoldReading[] = folds.map((fold) => {
    const reading = threeArmReading({
      reference: fold.reference,
      held: fold.held,
      live: fold.live,
      seed: resolved.seed,
      resamples: resolved.resamples,
    });
    return {
      label: fold.label,
      tasks: fold.reference.tasks.length,
      served: { held: fold.held.servedPacks, live: fold.live.servedPacks },
      knowledge: contrastOf(reading.knowledge),
      selection: contrastOf(reading.selection),
      net: contrastOf(reading.net),
    };
  });

  const poolOf = (pick: (fold: CrossfitArmGrid) => ThreeArmArm, name: string): ThreeArmArm => ({
    name,
    tasks: folds.flatMap((fold) => [...pick(fold).tasks]),
    servedPacks: folds.reduce((sum, fold) => sum + pick(fold).servedPacks, 0),
  });
  const pooled = threeArmReading({
    reference: poolOf((fold) => fold.reference, 'reference'),
    held: poolOf((fold) => fold.held, 'held'),
    live: poolOf((fold) => fold.live, 'live'),
    seed: resolved.seed,
    resamples: resolved.resamples,
  });

  const tasks = evaluatedBy.size;
  const universe = (corpus as string[]).length;
  const unseen = [...evaluatedBy.keys()].filter((id) => !learnedBy.has(id)).length;
  const knowledge = contrastOf(pooled.knowledge);
  const selection = contrastOf(pooled.selection);
  const net = contrastOf(pooled.net);
  return {
    folds: foldsReading,
    tasks,
    universe,
    complete: tasks === universe,
    learned: learnedBy.size,
    unseen,
    knowledge,
    selection,
    net,
    additivityPp: knowledge.deltaPp + selection.deltaPp - net.deltaPp,
    agreeInSign: {
      knowledge: agreesInSign(foldsReading.map((fold) => fold.knowledge.deltaPp)),
      selection: agreesInSign(foldsReading.map((fold) => fold.selection.deltaPp)),
      net: agreesInSign(foldsReading.map((fold) => fold.net.deltaPp)),
    },
  };
}

function lineFor(name: string, c: CrossfitArmContrast): string {
  const verdict = c.verdict.state;
  return (
    `[crossfit] ${name}: delta=${c.deltaPp.toFixed(2)}pp [${c.ciLowPp.toFixed(2)}, ${c.ciHighPp.toFixed(2)}] ` +
    `p=${c.p.toFixed(4)} mde=${c.detectablePp === Number.POSITIVE_INFINITY ? 'inf' : c.detectablePp.toFixed(2)}pp ` +
    `paired=${String(c.paired)} -> ${verdict}`
  );
}

export function crossfitArmLines(reading: CrossfitArmReading): string[] {
  const lines: string[] = [
    `[crossfit] folds=${String(reading.folds.length)} tasks=${String(reading.tasks)}/${String(reading.universe)} ` +
      `complete=${reading.complete ? 'yes' : 'no'} learned=${String(reading.learned)} unseen=${String(reading.unseen)} ` +
      `agree=${String(reading.agreeInSign.knowledge)}/${String(reading.agreeInSign.selection)}/${String(reading.agreeInSign.net)}`,
  ];
  for (const fold of reading.folds) {
    lines.push(
      `[crossfit] fold '${fold.label}': tasks=${String(fold.tasks)} ` +
        `knowledge=${fold.knowledge.deltaPp.toFixed(2)}pp selection=${fold.selection.deltaPp.toFixed(2)}pp ` +
        `net=${fold.net.deltaPp.toFixed(2)}pp`,
    );
  }
  lines.push(lineFor('pooled knowledge (reference -> held)', reading.knowledge));
  lines.push(lineFor('pooled selection (held -> live)', reading.selection));
  lines.push(lineFor('pooled net (reference -> live)', reading.net));
  return lines;
}
