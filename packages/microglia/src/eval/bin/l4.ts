/**
 * L4 — τ²-bench, pass^4, against ALTK-Evolve on the same split.
 *
 * Three inputs, in order of preference, because they answer three different
 * questions and only one of them needs the environment:
 *
 *   TAU_RESULTS  a recorded τ² result document. Re-scores a run that already
 *                happened, so the reader and the gates can be exercised on a
 *                machine that cannot run an agent.
 *   TAU_DRIVER   a module exporting `run()`. Installs the agent, runs the split,
 *                and returns the estimator's input itself.
 *   neither      not-run. A missing environment is not a failed gate, and it must
 *                not look like one in the record.
 *
 * A fourth outcome is *not* the same as not-run: a document that parsed but
 * cannot be scored (a partial grid, an unscored denominator) is a refusal, exits
 * non-zero, and names the reason. That is the difference between "we could not
 * measure" and "we measured something invalid".
 */
import { readFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import {
  L4ParseError,
  armBillLine,
  armBillMetrics,
  armBillOf,
  comparePaired,
  compareToPublished,
  denominatorFieldsOf,
  trialRateOf,
  meanPassAtK,
  facadePairState,
  isNoMeasurementRefusal,
  notedFacadeArtifact,
  shapeArmArtifact,
  type ShapeArmRecord,
  pairedFacadeArtifact,
  pairedVerdict,
  parseTauResults,
  recurrenceGate,
  sampleGates,
  readPrereg,
  perTaskRows,
  toPassAtK,
  resolveArmKind,
  type PassAtKInput,
  type Tau2ArmKind,
} from '@agentix-e/microglia/eval';
import type {
  NoMeasurementMarker,
  NotedFacadeReading,
  PairedFacadeReading,
  Tau2ArmRecord,
  Tau2PhaseUsage,
  TauTrialRow,
} from '@agentix-e/microglia/eval';
import { writeJson, writeResult } from './lib.js';
import {
  COMPETITOR_PASS4,
  PUBLISHED_K,
  minTasksOf,
  scenarioBarOf,
  sotaLineOf,
} from '@agentix-e/microglia/eval';

const BAR = 0.05;
/**
 * The `k` this arm is scored at, from the same variable the driver reads.
 *
 * It was the literal `4` while `tau2-driver` used `TAU_TRIALS`, so a dispatch at one trial produced a
 * `pass^1` grid that this file labelled `k: 4` — a record that would have certified the wrong
 * statistic without any gate noticing. Derived here so the two cannot disagree, and the published
 * bar is withheld below when it is not a `pass^4`, because `57.5% pass^4` is not a bar for `pass^1`.
 */
function trialsOf(value: string | undefined): number {
  const parsed = Number((value ?? '').trim());
  return Number.isInteger(parsed) && parsed >= 1 ? parsed : 4;
}
const K = trialsOf(process.env['TAU_TRIALS']);
/**
 * The scenario this arm answered, and whether a published number is a bar for it.
 *
 * The lane shipped with one published reference — ALTK-Evolve on τ²-retail — and graded every arm
 * against it. On a second scenario that is a category error rather than a strict bar: the delta
 * would measure the two scenarios. `l4-scenario.ts` holds the rule and its reason.
 */
const SCENARIO = process.env['TAU_TEST_DOMAIN'] ?? process.env['TAU_DOMAIN'] ?? 'retail';
/**
 * The model this arm ran, which the bar has to know about.
 *
 * ALTK-Evolve's 57.5 is a GPT-4.1 ReAct agent and this lane runs DeepSeek; the comparison is
 * therefore across backbones, and an artefact that reported only `pass^4 >= published + 0.05` was
 * attributing a model difference to the memory. The bar keeps its arithmetic and states both names.
 */
const RUN_MODEL = process.env['TAU_MODEL'] ?? '';
const scenarioBar = scenarioBarOf(SCENARIO, RUN_MODEL);
const MIN_TASKS = minTasksOf(process.env['TAU_MIN_TASKS']);

/**
 * An environment variable that a workflow did not set.
 *
 * `vars.TAU_RESULTS` expands to the empty string when the variable does not exist,
 * so `process.env.TAU_RESULTS` is `''` rather than `undefined`. Reading that as a
 * path made the lane try to open `results.json` in the working directory and fail
 * with ENOENT — a missing variable reported as a filesystem bug.
 */
function envPath(name: string): string | undefined {
  const value = process.env[name];
  return value === undefined || value.trim() === '' ? undefined : value;
}

const resultsPath = envPath('TAU_RESULTS');
const driver = envPath('TAU_DRIVER');
/**
 * Another arm's artefact, for a paired comparison.
 *
 * Two means are not a comparison: they differ by the memory, by the day, and by
 * whatever the endpoint was doing. With the per-task results of both arms, the same
 * tasks can be paired and the difference gets an interval and a p-value. Optional,
 * because an arm can be measured before its partner exists.
 */
const referencePath = envPath('TAU_REFERENCE');

/** A directory form keeps its document in `results.json`; a file form is itself. */
async function readDocument(path: string): Promise<string> {
  try {
    return await readFile(path, 'utf8');
  } catch {
    return readFile(join(path, 'results.json'), 'utf8');
  }
}

async function notRun(reason?: string): Promise<never> {
  await writeResult({
    id: 'poc-l4',
    title: 'L4 — τ²-bench pass^4 (not run: no environment)',
    ranAt: new Date().toISOString(),
    model: 'none',
    n: 0,
    calls: 0,
    metrics: {
      status_not_run: 1,
      published_bar_applies: scenarioBar.comparable ? 1 : 0,
      bar: BAR,
      k: K,
      ...(reason === undefined ? {} : { status_driver_missing: 1 }),
    },
    notes: [
      'The metric layer is live (passk.ts) and so is the result reader (l4.ts, tested against both storage forms upstream ships).',
      'No result is claimed. τ²-retail and τ²-airline need a tool-calling sandbox and a user simulator; this lane reports not-run rather than a zero it did not measure.',
      'Set TAU_RESULTS to a recorded result document to re-score one, or TAU_DRIVER to a module exporting run(): Promise<readonly PassAtKInput[]> to run a split.',
      ...(reason === undefined ? [] : [reason]),
    ],
  });
  process.stdout.write(
    `[poc-l4] not-run: ${reason ?? 'neither TAU_RESULTS nor TAU_DRIVER is set'}\n`,
  );
  process.exit(0);
}

/**
 * Refuse a run that cannot be scored, and say why.
 *
 * The exit code is non-zero on purpose: a partial grid is a defective run, not a
 * missing environment, and a lane that exited 0 here would appear in the record
 * as a run that happened and produced nothing.
 */
/**
 * Record a run that was stopped by the pre-flight provider gate.
 *
 * `status_no_measurement` is distinct from `status_not_run`: an endpoint that
 * refused every call is not an environment that was never configured, and a
 * green skip would be exactly the quiet failure R48's first dispatch produced.
 * Exit 0 because nothing was measured, not because something passed.
 */
async function noMeasurement(marker: NoMeasurementMarker): Promise<never> {
  await writeResult({
    id: 'poc-l4',
    title: 'L4 — τ²-bench pass^4 (no measurement: the run stopped before any task was scored)',
    ranAt: new Date().toISOString(),
    model: process.env['TAU_MODEL'] ?? 'unknown',
    n: 0,
    calls: 0,
    metrics: {
      status_no_measurement: marker.status_no_measurement,
      status_not_run: marker.status_not_run,
      published_bar_applies: scenarioBar.comparable ? 1 : 0,
      bar: BAR,
      k: K,
    },
    // R111: what the run knew when it stopped, kept beside the sentence that says it stopped.
    //
    // A no-measurement artefact is the one file with no result in it, so it is the one file whose
    // whole value is diagnostic -- and it used to carry three lines. R104's stop cost a learn half
    // (74 episodes) and left behind a sentence about fifteen corrections and no record of those
    // corrections, of the store's shape supply, or of what the distiller replied. Every one of those
    // was in the driver's process and died with it.
    ...(marker.diagnostics === undefined ? {} : { diagnostics: marker.diagnostics }),
    notes: [
      `The run stopped before any task was scored: ${marker.reason}`,
      `Claim: ${marker.claim}. No pass^4, no paired delta and no revert is produced by this run.`,
      'A stop before measurement is an infrastructure or instrument fact, not a missing environment and not a result.',
    ],
  });
  process.stdout.write(`[poc-l4] no measurement: ${marker.reason}\n`);
  process.exit(0);
}

async function refuse(error: L4ParseError, source: string): Promise<never> {
  await writeResult({
    id: 'poc-l4',
    title: 'L4 — τ²-bench pass^4 (refused: the run cannot be scored)',
    ranAt: new Date().toISOString(),
    model: process.env['TAU_MODEL'] ?? 'unknown',
    n: 0,
    calls: 0,
    metrics: { status_refused: 1, published_bar_applies: scenarioBar.comparable ? 1 : 0, bar: BAR, k: K },
    notes: [
      `Refused with reason \`${error.reason}\`: ${error.message}`,
      `Source: ${source}. A refused run is neither a zero nor a not-run: the split was measured and cannot be scored as specified.`,
    ],
  });
  process.stderr.write(`[poc-l4] refused (${error.reason}): ${error.message}\n`);
  process.exit(1);
}

type Measurement = {
  readonly tasks: readonly PassAtKInput[];
  readonly unscored: readonly string[];
  readonly domain?: string;
  readonly format: string;
  readonly inferredTrials: number;
  /**
   * What the driver could see, when it exports an `instrument()`.
   *
   * A re-scored results file has no such function: the run it describes happened elsewhere and the
   * counts did not cross back. Absent is therefore the honest value for that path, and it is why the
   * protocol's gates can be graded on a driver run and not on a re-scoring — a difference the artefact
   * states in a field rather than leaving to the reader to notice.
   *
   * The lane does not grade them here. `l4-pair` does, through `tau2GateAudit`, because most of the
   * protocol's gates read a *pair* of arms and one arm's artefact cannot answer them.
   */
  readonly instrumentation?: Tau2ArmRecord;
  /**
   * The evaluated half's episodes, when the driver exports a `trials()`.
   *
   * A re-scored document has them inside the file it read, and the cross-domain reading needs them
   * on both sides of a pair; a run whose driver did not export them writes no ledger, and `l4-pair`
   * reports the transfer family as absent rather than green.
   */
  readonly trialRows?: readonly TauTrialRow[];
  /**
   * One driver run's paired-facade verdict, when the driver exports
   * `pairedFacades()`. Absent on a re-scored document and on every driver
   * before R49; an absent field is a single-facade run, not a failed pair.
   */
  readonly pairedFacades?: PairedFacadeReading;
  /**
   * R53's three-level note record, when the driver exports `notedFacades()`.
   *
   * Absent on a re-scored document and on every driver before R53; an absent field is a
   * run that never varied the note, not a failed three-level arm.
   */
  readonly notedFacades?: NotedFacadeReading;
  /**
   * R109a's two-unit record, when the driver exports `shapeArms()`.
   *
   * Absent on a re-scored document and on every driver before R109a; an absent field is a run that
   * never varied the unit, not a failed two-unit arm.
   */
  readonly shapeArms?: ShapeArmRecord;
  /**
   * Where the `unscored` list came from, because an empty list has two meanings.
   *
   * `document` is a results file, where the reader itself counted the nulls. `ids` and `count` are a
   * driver that said so. `unreported` is a driver that exported neither channel: it is not zero, and
   * the artefact has to be able to distinguish "no task was unscored" from "this driver never said".
   */
  readonly unscoredSource?: 'document' | 'ids' | 'count' | 'unreported';
  /**
   * The provider's own account of the phase, from wherever this run could read one.
   *
   * Absent on a re-scored upstream document, which carries no bill, and on a driver that exported an
   * `instrument()` without a census. Absent is the honest value: `armBillOf` turns it into an explicit
   * "unmeasured" rather than into the zero this file used to write.
   */
  readonly usage?: Tau2PhaseUsage;
};

/**
 * The unscored tasks of a driver run, and how this file came to know about them.
 *
 * R92 published `pass4 0.7586` over **29 of 40** tasks with `unscored_tasks: 0`. The driver had
 * counted eleven tasks whose episodes all ended in `INFRASTRUCTURE_ERROR`, `scoredArm` had dropped
 * them from the grid — correctly, because a task with no verdict is not a failure — and the count
 * never crossed the module boundary, because this path returned a literal empty list.
 *
 * The consequence was not cosmetic: `l4-fully-scored` read zero and passed, so the artefact
 * certified a complete grid while its own `tau2.unscored` field said eleven. A gate that cannot see
 * the difference between `0` and `not reported` is a green square over a missing quarter of the
 * sample, which is the defect class this repository exists to refuse.
 *
 * Three channels, in order of authority:
 *
 *   1. the driver names them (`unscoredTasks()`): quoted verbatim;
 *   2. the driver counts them (`instrument().unscored`): the count is carried and the ids are
 *      placeholders that say they are placeholders, so no reader mistakes one for a task id;
 *   3. neither: `unreported`, which is not zero.
 */
function unscoredOf(
  loaded: { readonly unscoredTasks?: () => readonly string[] | undefined },
  instrumentation: Tau2ArmRecord | undefined,
): { readonly ids: readonly string[]; readonly source: 'ids' | 'count' | 'unreported' } {
  const named = loaded.unscoredTasks?.();
  if (named !== undefined && named.length > 0) return { ids: named, source: 'ids' };
  const count = instrumentation?.unscored ?? 0;
  if (count > 0) {
    return {
      ids: Array.from({ length: count }, (_, index) => `unidentified/${String(index + 1)}`),
      source: 'count',
    };
  }
  // A driver that answered "none" through either channel has said something; a driver that answered
  // nothing has not.
  if (instrumentation !== undefined) return { ids: [], source: 'count' };
  return { ids: [], source: 'unreported' };
}

async function measureFromResults(path: string): Promise<Measurement> {
  let run;
  try {
    run = parseTauResults(await readDocument(path));
    const scored = toPassAtK(run, K);
    return {
      tasks: scored.tasks,
      unscored: scored.unscored,
      ...(run.domain === undefined ? {} : { domain: run.domain }),
      format: run.format,
      inferredTrials: run.inferredTrials,
      unscoredSource: 'document',
      // R198: the bill a recorded document carries, when a writer put one in it. Absent on upstream's
      // own file, which is why the artefact says "unmeasured" instead of "zero calls".
      ...(run.usage === undefined ? {} : { usage: run.usage }),
    };
  } catch (error) {
    if (error instanceof L4ParseError) return refuse(error, path);
    throw error;
  }
}

async function measureFromDriver(module: string): Promise<Measurement> {
  // A relative specifier in a dynamic `import` resolves against *this file*, not the
  // working directory, so `./packages/microglia/src/eval/bin/tau2-driver.ts` - the obvious way
  // to name a driver in a workflow - would look for it inside `bin/`. Resolving
  // against the working directory is what a caller means, and it is what the
  // environment variable's documentation says.
  const specifier =
    module.startsWith('.') || module.startsWith('/') ? pathToFileURL(resolve(module)).href : module;
  let loaded: {
    run: () => Promise<readonly PassAtKInput[]>;
    instrument?: () => Tau2ArmRecord | undefined;
    unscoredTasks?: () => readonly string[] | undefined;
    trials?: () => readonly TauTrialRow[] | undefined;
    pairedFacades?: () => PairedFacadeReading | undefined;
    notedFacades?: () => NotedFacadeReading | undefined;
    shapeArms?: () => ShapeArmRecord | undefined;
  };
  try {
    loaded = (await import(specifier)) as {
      run: () => Promise<readonly PassAtKInput[]>;
      instrument?: () => Tau2ArmRecord | undefined;
      unscoredTasks?: () => readonly string[] | undefined;
      trials?: () => readonly TauTrialRow[] | undefined;
      pairedFacades?: () => PairedFacadeReading | undefined;
      notedFacades?: () => NotedFacadeReading | undefined;
      shapeArms?: () => ShapeArmRecord | undefined;
    };
  } catch (error) {
    // A driver that cannot be *resolved* is an absent environment, not a failed
    // measurement: the variable names a module that is not there. A driver that
    // loads and then throws is the opposite, and propagates.
    if ((error as { code?: string }).code === 'ERR_MODULE_NOT_FOUND') {
      await notRun(
        `TAU_DRIVER names '${module}', which does not exist. The variable is set, so this run reports not-run rather than a zero: an environment that cannot be reached is not a measurement that failed.`,
      );
    }
    throw error;
  }
  let tasks: readonly PassAtKInput[];
  try {
    tasks = await loaded.run();
  } catch (error) {
    // The driver is dynamically imported, so the error's class identity is not
    // shared across the module boundary: the marker's STRUCTURE is the
    // contract. That covers the pre-flight provider refusal and every other
    // stop before measuring (an empty store, an unattestable pair scope), which
    // must not reach a reader as an unhandled stack trace.
    if (isNoMeasurementRefusal(error)) {
      await noMeasurement(error.marker);
    }
    throw error;
  }
  // Read after the run: the function reports what happened, and calling it before would describe a
  // process that had not started.
  const instrumentation = loaded.instrument?.();
  const trialRows = loaded.trials?.();
  const pairedFacades = loaded.pairedFacades?.();
  const notedFacades = loaded.notedFacades?.();
  const shapeArmRecord = loaded.shapeArms?.();
  const unscored = unscoredOf(loaded, instrumentation);
  return {
    tasks,
    unscored: unscored.ids,
    format: 'driver',
    inferredTrials: 0,
    ...(instrumentation === undefined ? {} : { instrumentation }),
    // R198: the census the driver's own record carries. Read from the record this file already holds
    // rather than from a second export, so the arm's bill and the arm's store cannot come from two
    // different processes.
    ...(instrumentation?.usage === undefined ? {} : { usage: instrumentation.usage }),
    ...(trialRows === undefined ? {} : { trialRows }),
    ...(pairedFacades === undefined ? {} : { pairedFacades }),
    ...(notedFacades === undefined ? {} : { notedFacades }),
    ...(shapeArmRecord === undefined ? {} : { shapeArms: shapeArmRecord }),
    unscoredSource: unscored.source,
  };
}

if (resultsPath === undefined && driver === undefined) await notRun();

const source = resultsPath ?? (driver as string);
const measured =
  resultsPath === undefined ? await measureFromDriver(driver as string) : await measureFromResults(resultsPath);

const mean = meanPassAtK(measured.tasks);
/**
 * Which arm this file is grading.
 *
 * `TAU_MEMORY=false` is the reference arm: the same tasks, the same model, no store. It is the
 * control the memory arm is paired against, so it is not held to the published bar — see
 * `sampleGates` for the six dispatches that ended red before this distinction existed.
 */
/**
 * Which arm this file is grading.
 *
 * `TAU_MEMORY=false` is the reference arm: the same tasks, the same model, no store. It is the
 * control the memory arm is paired against, so it is not held to the published bar — see
 * `sampleGates` for the six dispatches that ended red before this distinction existed.
 *
 * `TAU_SCAFFOLD=empty-pack` is R101's wrapper-only arm. Read through the same resolver the driver
 * reads, so the two processes cannot disagree about which arm was bought: this file decides what the
 * artefact says about the run, and an artefact whose `arm` disagreed with the episodes behind it would
 * be the one error a paired readback cannot detect.
 */
const arm: Tau2ArmKind = resolveArmKind(process.env);
/**
 * The distractor this dispatch planted, when it planted one.
 *
 * Read from the same variable the driver reads, because the two files are reading one dispatch: a run
 * that plants `far` and a run that plants nothing are the same measurement to this file and different
 * experiments to the readback. See `sampleGates` for why a planted arm is not held to the published
 * bar — R57's `far` arm missed it while behaving exactly as registered.
 */
const plantedArm = (process.env['TAU_PLANTED_RULES'] ?? '').trim();
// `pass^k` at k != 4 is a different statistic from the one the published rows report, and a delta
// across the two would read as a memory effect. Withheld rather than annotated, because a number a
// reader can divide by is a number that gets quoted.
const compared =
  scenarioBar.published === null || K !== PUBLISHED_K || arm !== 'memory'
    ? undefined
    : compareToPublished(mean, scenarioBar.published, BAR);

/**
 * R120 — the bar the registration named, read from the registration rather than assumed here.
 *
 * R119's file states that the claim needs the interval's lower bound to clear 0.575, and the gate
 * compared a point estimate to `published + 5pp`. The two bars are not the same test, and the gate's
 * was the lenient one: a run at 0.63 would have been green under a file that says 0.75 is the floor.
 * The header is the only place the two can be reconciled, so it is read here and passed through.
 *
 * A registration that does not parse **stops the run** rather than falling back to `point`: a dispatch
 * graded by a ruler nobody declared is the defect this exists to remove, and a silent fallback would
 * reproduce it in the one case where the file is definitely wrong.
 */
const claimRuler = ((): 'point' | 'interval' | undefined => {
  const file = (process.env['TAU_PREREG_FILE'] ?? '').trim();
  if (file === '') return undefined;
  // Named but unreadable is a different statement from unnamed: a dispatch that pointed at a path and
  // silently fell back to the point ruler would be the defect this whole branch removes. A push run
  // names no file at all, and that is the case the empty check above covers.
  let markdown: string;
  try {
    markdown = readFileSync(file, 'utf8');
  } catch {
    process.stderr.write(`[l4] TAU_PREREG_FILE names ${file}, which cannot be read\n`);
    process.exit(2);
  }
  const reading = readPrereg(markdown, file);
  if (reading.prereg === undefined || reading.problems.length > 0) {
    const first = reading.problems[0];
    const detail = first === undefined ? 'no header' : `${first.where} ${first.problem}`;
    process.stderr.write(`[l4] registration ${file} does not parse: ${detail}\n`);
    process.exit(2);
  }
  return reading.prereg.claimRuler;
})();
const coversSplit = measured.tasks.length >= MIN_TASKS;
type ReferenceTask = { readonly id: string; readonly passed_all: boolean };
let paired: { delta: number; low: number; high: number; p: number; n: number } | undefined;
if (referencePath !== undefined) {
  const document = JSON.parse(await readFile(referencePath, 'utf8')) as { per_task?: ReferenceTask[] };
  const before = new Map((document.per_task ?? []).map((entry) => [entry.id, entry.passed_all]));
  const common = measured.tasks.filter((task) => task.taskId !== undefined && before.has(task.taskId));
  if (common.length > 0) {
    const comparison = comparePaired(
      common.map((task) => before.get(task.taskId as string) === true),
      common.map((task) => task.successes === task.trials),
      7,
      10_000,
    );
    paired = {
      delta: comparison.delta * 100,
      low: comparison.deltaCI.low * 100,
      high: comparison.deltaCI.high * 100,
      p: comparison.p,
      n: comparison.n,
    };
  }
}

const gates = [
  ...sampleGates({
    arm,
    pass4: mean,
    tasks: measured.tasks.length,
    unscored: measured.unscored.length,
    minTasks: MIN_TASKS,
    published: compared === undefined || scenarioBar.published === null ? undefined : { value: scenarioBar.published },
    bar: BAR,
    ...(claimRuler === undefined ? {} : { ruler: claimRuler }),
    ...(plantedArm === '' ? {} : { planted: { arm: plantedArm } }),
  }),
  // R50. This arm has no reference arm of its own. When one is supplied the gate
  // is graded by `pairedVerdict`, which blocks on harm — the R45 rule — rather than
  // on a delta and a p-value the split cannot deliver. When none is supplied the
  // gate is **omitted**, because the house convention two lines above is that
  // omitting a gate is a statement and not a pass: the previous version printed
  // `PASS l4-paired: no reference arm`, which is a green square for a question this
  // artefact cannot ask. The pair step (`bin/l4-pair.ts`) owns that question.
  ...(paired === undefined
    ? []
    : [
        (() => {
          const verdict = pairedVerdict({
            deltaPp: paired.delta,
            p: paired.p,
            paired: paired.n,
            // The arm artefact does not carry its own served-pack count at this
            // point; the pair step reads it from `remember` and grades the branch
            // there. Passing 0 keeps the below-bar branch from firing on a number
            // this file does not have.
            servedPacks: 0,
            // `Infinity` because this file has the delta and the p-value but not
            // the discordance, so it cannot estimate a resolution and must not
            // pretend to: an unestimable resolution can support neither a benefit
            // nor an equivalence claim, and `pairedVerdict` reads it that way.
            detectablePp: Number.POSITIVE_INFINITY,
          });
          return {
            id: 'l4-paired',
            pass: verdict.state !== 'HARM',
            actual: `${paired.delta.toFixed(2)}pp (p=${paired.p.toFixed(4)}): ${verdict.state}`,
            criterion: 'against the same agent without the memory: neither R45 revert branch fires',
          };
        })(),
      ]),
  // A registered pair must not be a cross-run comparison. NO_MEASUREMENT is
  // not a failure here: it is an instrument that did not measure, and the
  // workflow's readback step annotates it explicitly. REFUSED_CROSS_RUN is a
  // broken design and blocks.
  ...(measured.pairedFacades === undefined
    ? []
    : [
        {
          id: 'l4-facade-pair',
          pass: facadePairState(measured.pairedFacades) !== 'REFUSED_CROSS_RUN',
          actual: facadePairState(measured.pairedFacades),
          criterion: 'a registered within-run pair is never a cross-run comparison',
        },
      ]),
  // R58: a trace arm's support reading is only a reading if the artefact's two distributions
  // describe the store it also reports. Graded as a gate rather than printed as a footnote, because
  // the run that fails it has no recurrence number to interpret — and because a trace arm whose
  // consolidation pass never ran carries the treatment's name and the control's store.
  ...(() => {
    const unit = measured.instrumentation?.distillUnit;
    if (unit === undefined || unit.unit !== 'trace') return [];
    const gate = recurrenceGate(unit, measured.instrumentation?.storeItems);
    return [{ id: 'l4-support-recurrence', pass: gate.pass, actual: gate.actual, criterion: gate.criterion }];
  })(),
  // R53: a three-level arm whose arms served different items is not a note effect. The
  // control is graded as a gate rather than printed as a footnote, because the run that
  // fails it has no interpretable delta at all.
  ...(measured.notedFacades === undefined
    ? []
    : [
        {
          id: 'l4-note-identity',
          pass: measured.notedFacades.packIdentity.mismatched === 0,
          actual: `${String(measured.notedFacades.packIdentity.mismatched)} mismatch of ${String(
            measured.notedFacades.packIdentity.compared,
          )} shared request(s)`,
          criterion: 'the three note levels serve the same items for every request two of them saw',
        },
      ]),
];

// The second denominator, computed before the artefact is written so the log line and the file cannot
// disagree. `writeResult` renders every key of `metrics`, so these four fields reach the dispatch's log,
// the committed artefact and a readback at once -- and a reader of the log no longer has to download
// anything to learn that a 0.750 came from 141 of 160 episodes.
const episodeFields = denominatorFieldsOf(trialRateOf(perTaskRows(measured.tasks)));

/**
 * R198 — what this arm was billed, and whether anybody measured it.
 *
 * Computed once, before the artefact is written, because the log line and the file would otherwise
 * disagree about a run whose bill arrived through only one of the two channels. `calls` was a literal
 * `0` here for the lane's whole history: the driver had been counting provider calls since R103 and the
 * number never reached the file a reader opens first, so every cost claim about this lane had to be
 * assembled by hand from a workflow log.
 */
const bill = armBillOf(measured.usage);

await writeResult({
  id: 'poc-l4',
  title: 'L4 — τ²-bench pass^4 against ALTK-Evolve',
  ranAt: new Date().toISOString(),
  model: process.env['TAU_MODEL'] ?? 'unknown',
  n: measured.tasks.length,
  calls: bill.calls,
  // R198: the census itself, not only its summary. Written at the root so any lane's artefact can be
  // priced by the same reader; the `tau2.usage` copy below stays for the readers that predate this
  // field, and both are the same object rather than two measurements.
  ...(measured.usage === undefined ? {} : { usage: measured.usage }),
  metrics: {
    pass4: mean,
    // R198: the three states of the bill, always written as a pair of flags (`0/0` census, `0/1` count,
    // `1/0` silence) plus the token columns the census carried. A cost axis that cannot be told from a
    // missing one is how the τ² lane bought accuracy three times and priced it never.
    ...armBillMetrics(bill),
    // R120: the level at which this `n` has resolution, beside the level the competitor's table is
    // written at. Two runs of one lane measured 0.600 and 0.750 off 140 and 141 episodes of 160, so a
    // headline without its rate is a number a reader cannot tell from a coin.
    ...(episodeFields ?? {}),
    // A bar that does not apply is reported as absent rather than as a number a reader could divide
    // by: `published_bar_applies` says which of the two this file is.
    ...(scenarioBar.published === null || K !== PUBLISHED_K
      ? {}
      : { published_pass4: scenarioBar.published }),
    // The competitor's submitted number as well as its baseline: beating `0.575` says a memory beat no
    // memory, and beating `0.6754` says it beat ALTK-Evolve. Recorded as a number so a readback does not
    // carry its own copy of the constant, which is how two definitions of a bar start to drift.
    ...(scenarioBar.published === null || K !== PUBLISHED_K
      ? {}
      : { competitor_pass4: COMPETITOR_PASS4 }),
    // Which arm this is, because the two are graded differently and a reader of the artefact
    // cannot otherwise tell a control that failed a bar from a treatment that missed one. R101's third
    // arm keeps the `0`/`1` pair meaning what it always meant and states itself in the flag below, so a
    // readback written before the scaffold arm existed still reads this field the same way.
    arm: arm === 'reference' ? 0 : 1,
    scaffold_arm: arm === 'scaffold' ? 1 : 0,
    published_bar_applies:
      scenarioBar.comparable && arm === 'memory' && plantedArm === '' && K === PUBLISHED_K
        ? 1
        : 0,
    // Whether the bar and this arm were measured on the same model. `0` does not withdraw the gate:
    // "above 57.5 + 5pp" is still a fact about the run, and a gate that vanishes whenever the
    // backbone differs would be unfalsifiable on the lane's only published reference. It says the
    // delta is a model difference as well as a prompt difference, which is what a ranking needs.
    bar_backbone_matches: scenarioBar.sameBackbone ? 1 : 0,
    // Whether the bar and this arm were scored by the same statistic. `0` is why `published_bar_applies`
    // is `0` and it is the only place that reason is written: a readback that saw the flag alone could
    // not tell a `k = 1` dispatch from an airline dispatch from a scaffold arm, and R152c is a run whose
    // `metrics.k` was `1` beside a field named `pass4` with nothing anywhere joining the two.
    bar_k_matches: K === PUBLISHED_K ? 1 : 0,
    // Which of the two bars this file was graded by, as a flag rather than a name: `metrics` is a
    // record of numbers, and the name is already in the artefact where it belongs — `tau2.plant.arm`,
    // written by the driver that planted the rules. `1` here means "the published bar was not this
    // arm's", the third arm kind `sampleGates` documents.
    planted_arm: plantedArm === '' ? 0 : 1,
    // Omitted for a planted arm as well, for the same reason the gate is: a delta against the published
    // number is the competitive reading, and a distractor arm is graded by its paired ledger instead.
    ...(compared === undefined || arm !== 'memory' || plantedArm !== ''
      ? {}
      : { delta: compared.delta }),
    tasks: measured.tasks.length,
    unscored_tasks: measured.unscored.length,
    // Whether the count above came from an instrument that looked, or from a driver that never said.
    // `0` is not read as a failure here — a driver written before this field cannot answer — but it
    // stops the artefact from presenting silence as a complete grid.
    unscored_reported: measured.unscoredSource === 'unreported' ? 0 : 1,
    min_tasks: MIN_TASKS,
    ...(paired === undefined ? {} : { paired_delta_pp: paired.delta, paired_ci_low_pp: paired.low,
      paired_ci_high_pp: paired.high, paired_p: paired.p, paired_n: paired.n }),
    k: K,
    inferred_trials: measured.inferredTrials,
    gates_passed: gates.filter((gate) => gate.pass).length,
  },
  notes: [
    `Source: ${source} (${measured.format} form). Two arms must share the split.`,
    scenarioBar.note,
    // R198: the bill, in the sentence that says which of its three states it is in. Placed above the
    // accuracy lines because a reader comparing two arms reads the price first.
    armBillLine(bill, 'Arm bill'),
    sotaLineOf(SCENARIO, mean, measured.tasks.length),
    ...(episodeFields === null
      ? []
      : [
          `Two denominators: pass^4 is p^k over ${String(measured.tasks.length)} task(s) and \`episode_rate\` is over ${String(
            episodeFields.episode_trials,
          )} episode(s), whose half-width is ${episodeFields.episode_half_width_pp.toFixed(2)}pp against the headline's. \`rate_to_the_k\` is what the rate alone implies; a pass^4 above it is a *finding* — the misses clustered into fewer tasks — and not an improvement.`,
        ]),
    // `pass^${K}` rather than a literal: this sentence said `pass^4` on every arm, including the
    // `k = 1` dispatch R152c, where the name and the statistic disagreed in the only place a reader
    // looks first. The field `metrics.k` was right and the sentence beside it was not.
    `pass^${String(K)} is the unbiased C(c,${String(K)})/C(n,${String(K)}) mean over ${measured.tasks.length} tasks, with success defined as \`reward == 1.0\` exactly, as upstream scores it.`,
    // R156: why the bar was withheld, when it was withheld for the metric. `bar_backbone_matches` has said
    // this about the model since R92; the statistic had no such field, and a reader of `published_bar_applies:
    // 0` could not tell the three reasons apart.
    ...(K === PUBLISHED_K
      ? []
      : [
          `Metric: this arm was scored at k = ${String(K)} and both published bars are pass^${String(
            PUBLISHED_K,
          )}. \`published_bar_applies\` is 0 for that reason and the delta is withheld rather than annotated, because pass^1 and pass^4 are two statistics and a delta across them is not a memory effect.`,
        ]),
    coversSplit
      ? `The split covers the minimum: ${measured.tasks.length} scored tasks against a floor of ${MIN_TASKS}.`
      : `The split is short: ${measured.tasks.length} scored tasks against a minimum of ${MIN_TASKS}. Short splits and missed bars fail separately.`,
    ...(measured.unscored.length === 0
      ? []
      : [
          `Unscored: ${String(measured.unscored.length)} task(s) left the denominator${
            measured.unscoredSource === 'ids' ? ' (named by the driver)' : ''
          }. A task with no verdict is not a failure and does not enter pass^4, so the denominator this file reports is smaller than the split it ran.`,
        ]),
    ...(measured.unscoredSource === 'unreported'
      ? [
          'Unscored source: unreported. This driver exports neither `unscoredTasks()` nor `instrument().unscored`, so a zero in `unscored_tasks` means "never counted", not "none found".',
        ]
      : []),
  ],
  // Per-task outcomes, so the other arm can be paired against this artefact instead of
  // compared to its mean. Written by every run, used by `pnpm eval:l4-pair`.
  per_task: perTaskRows(measured.tasks),
  // What the driver counted, so the pairing step can grade the protocol's gates on this arm. Written
  // only when the driver exported an `instrument()`: an absent field is a run whose counts did not
  // cross the process boundary, and `l4-pair` reports those gates as absent rather than green.
  ...(measured.instrumentation === undefined ? {} : { tau2: measured.instrumentation }),
  // The episodes, so the other arm's artefact can be paired with this one rather than compared to
  // its mean. One row per trial, which is the unit the transfer gates reconcile.
  ...(measured.trialRows === undefined ? {} : { per_trial: measured.trialRows }),
  samples: gates,
});

// R49: the paired-facade reading is its OWN artefact. The main artefact above
// grades the registered memory facade against the memory-free reference; this
// one grades floor against floor inside one dispatch. Merging the two is how
// defect 28 and defect 29 became representable in the first place.
if (measured.pairedFacades !== undefined) {
  const artefact = pairedFacadeArtifact(measured.pairedFacades, new Date().toISOString());
  await writeJson('poc-l4-facade-pair', artefact);
  process.stdout.write(`[poc-l4-facade-pair] ${artefact.summary}\n`);
}

// R53: three note levels over one store is its OWN artefact, for the same reason the floor
// pair is: the main document grades the memory arm against the memory-free reference, and a
// note contrast is neither that nor a floor contrast.
if (measured.notedFacades !== undefined) {
  const artefact = notedFacadeArtifact(measured.notedFacades, new Date().toISOString());
  await writeJson('poc-l4-facade-notes', artefact);
  process.stdout.write(`[poc-l4-facade-notes] ${artefact.summary}\n`);
}

// R109a: two units over one store is its OWN artefact, for the reason the floor pair and the note
// levels are: the main document grades the memory arm against the memory-free reference, and a unit
// contrast is neither that nor a floor contrast nor a note contrast.
if (measured.shapeArms !== undefined) {
  const artefact = shapeArmArtifact(measured.shapeArms, new Date().toISOString());
  await writeJson('poc-l4-facade-shapes', artefact);
  process.stdout.write(`[poc-l4-facade-shapes] ${artefact.summary}\n`);
}

for (const gate of gates) {
  process.stdout.write(`  ${gate.pass ? 'PASS' : 'FAIL'} ${gate.id} ${gate.actual} (${gate.criterion})\n`);
}
if (gates.some((gate) => !gate.pass)) process.exit(1);
