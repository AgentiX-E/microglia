/**
 * The price of a three-arm grid, decided before the first call is made.
 *
 * `host-arms.yml` buys episodes from a provider, so its size has to be refused before the job
 * starts rather than reported after the bill arrives. The rule lived as an inline shell block until
 * R315, and it counted `test_tasks x replicates` while leaving `trials` out of the product — a
 * four-trial grid was checked as if it were one trial. The refactor to this module is therefore
 * also a fix: the budget is `test_tasks x replicates x trials`, the shape ceilings are constants
 * with their measured price beside them, and every refusal is a testable function rather than a
 * branch only a paid dispatch could reach.
 *
 * The refusals keep the workflow's own exit codes: the shell prints the message and exits with the
 * code the module carries, so an operator reading a red run sees the same number a test asserts.
 */

/** Ceilings in task-trials (one held-out task scored at one trial on one arm, counted once). */
export const GRID_CEILINGS = {
  /** A restored snapshot: measured $1.0129 across four 40-task grids at one trial (R314). */
  restoredStore: 160,
  /** A pinned learn list: no learn episodes, but the store still learns from the pin. */
  pinnedStore: 120,
  /**
   * The reversed official fold (`official-swapped`): 74 tasks x 4 trials = 296 task-trials, the
   * cross-fit's board-scale half (R315). At the measured $0.0021 an episode, three arms at the
   * ceiling are about $2.0 (≈ ¥14.6), or about ¥29 at the provider's peak rate, inside ¥40.
   */
  swappedFold: 320,
  /** Anything else buys a learn half, so the ceiling stays at the older conservative 24. */
  default: 24,
} as const;

export const GRID_LIMITS = {
  minReplicates: 1,
  maxReplicates: 5,
  minTrials: 1,
  maxTrials: 4,
} as const;

export type GridSizeInput = {
  readonly testTasks: string;
  readonly trainTasks: string;
  readonly trials: string;
  readonly replicates: string;
  readonly temperature: string;
  readonly memoryLayer: string;
  readonly taskSplit: string;
  readonly storePin: string;
  readonly storeFile: string;
};

export type GridBudget = {
  /** `test_tasks x replicates x trials`, the quantity compared with the ceiling. */
  readonly budget: number;
  readonly ceiling: number;
  readonly ledger: string;
  /** The one line the workflow prints into the step summary. */
  readonly summary: string;
  /** What the dispatch will buy at the measured episode rate: three arms over every task-trial. */
  readonly episodes: number;
};

/** A refusal that carries the workflow's exit code, so the runner fails with the same number. */
export class GridBudgetError extends Error {
  readonly exitCode: number;

  constructor(exitCode: number, message: string) {
    super(message);
    this.name = 'GridBudgetError';
    this.exitCode = exitCode;
  }
}

function wholeNumber(raw: string, name: string, min: number, max: number, exitCode: number): number {
  if (!/^\d+$/.test(raw)) {
    throw new GridBudgetError(exitCode, `${name} must be an integer, read '${raw}'`);
  }
  const value = Number(raw);
  if (value < min || value > max) {
    throw new GridBudgetError(exitCode, `${name}=${raw} is outside ${String(min)}..${String(max)}`);
  }
  return value;
}

/**
 * Validate one dispatch shape and return its budget.
 *
 * Throws `GridBudgetError` with the code the inline workflow used before this module existed:
 * 11 above the ceiling, 14 two store sources, 15 a bad replicate/trial count, 16 a memory layer that
 * is not a journal, 17 a temperature outside [0, 2], 18 an unknown task split, 19 a task count that
 * is not a positive integer (a zero here used to multiply the budget to zero and pass every ceiling).
 */
export function sizeGrid(input: GridSizeInput): GridBudget {
  const memoryLayer = input.memoryLayer;
  if (memoryLayer !== 'embedded' && memoryLayer !== 'cortex') {
    throw new GridBudgetError(
      16,
      `memory_layer '${memoryLayer}' is neither embedded nor cortex`,
    );
  }
  const replicates = wholeNumber(
    input.replicates,
    'replicates',
    GRID_LIMITS.minReplicates,
    GRID_LIMITS.maxReplicates,
    15,
  );
  const trials = wholeNumber(
    input.trials,
    'trials',
    GRID_LIMITS.minTrials,
    GRID_LIMITS.maxTrials,
    15,
  );
  if (input.temperature !== '') {
    const value = Number(input.temperature);
    if (!Number.isFinite(value) || value < 0 || value > 2) {
      throw new GridBudgetError(17, `temperature '${input.temperature}' is outside [0, 2]`);
    }
  }
  if (input.taskSplit !== 'official' && input.taskSplit !== 'official-swapped') {
    throw new GridBudgetError(
      18,
      `task_split '${input.taskSplit}' is neither official nor official-swapped`,
    );
  }
  const testTasks = wholeNumber(input.testTasks, 'test_tasks', 1, Number.MAX_SAFE_INTEGER, 19);
  // `train_tasks=0` means "all of the split", which is a documented shape; the others are counts.
  const trainTasks = wholeNumber(input.trainTasks, 'train_tasks', 0, Number.MAX_SAFE_INTEGER, 19);

  if (input.storeFile !== '' && input.storePin !== '') {
    throw new GridBudgetError(
      14,
      'store_file and store_pin name two experiments: a restored store has no learn half, so the pin ' +
        'would be a variable that changed nothing',
    );
  }

  let ceiling: number;
  let ledger: string;
  if (input.storeFile !== '') {
    ceiling = GRID_CEILINGS.restoredStore;
    ledger = 'three arms, one restored store, no learn half';
  } else if (input.storePin !== '') {
    ceiling = GRID_CEILINGS.pinnedStore;
    ledger = 'three arms, no learn half';
  } else if (input.taskSplit === 'official-swapped') {
    ceiling = GRID_CEILINGS.swappedFold;
    ledger = 'three arms, the reversed official fold (held arm writes the store)';
  } else {
    ceiling = GRID_CEILINGS.default;
    ledger = 'plus a learn half on the two arms with a store';
  }
  const budget = testTasks * replicates * trials;
  if (budget > ceiling) {
    throw new GridBudgetError(
      11,
      `${String(replicates)} grid(s) x ${String(testTasks)} held-out task(s) x ${String(trials)} trial(s) = ` +
        `${String(budget)} is above the round's budget (${String(ceiling)} is the ceiling for ${ledger})`,
    );
  }
  const temperature = input.temperature === '' ? 'provider-default' : input.temperature;
  const summary =
    `grid: 3 arms x ${String(testTasks)} test task(s) x ${String(replicates)} replicate(s) x ` +
    `${String(trials)} trial(s), ${ledger}, pin='${input.storePin || 'none'}', ` +
    `store='${input.storeFile || 'none'}', temperature='${temperature}', memory_layer='${memoryLayer}', ` +
    `task_split='${input.taskSplit}', train cap ${String(trainTasks)}`;
  return { budget, ceiling, ledger, summary, episodes: 3 * budget };
}
