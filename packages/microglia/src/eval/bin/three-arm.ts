/**
 * The three-arm reading, from three scored artefacts.
 *
 * Inputs are this lane's own `poc-l4.json` documents — one per arm — because a pairing step that needed its
 * own run would be a step nobody re-runs. Output is `eval/results/poc-three-arm.json`: the three contrasts,
 * their intervals, their verdicts, and the state patch a presentation stream would carry.
 *
 * ## `--check` recomputes from the artefact's own rows
 *
 * The reading is a function of the three task lists and nothing else, so the file carries those lists and
 * the check re-derives every number from them. A committed reading then cannot outlive a change to the
 * arithmetic that produced it: the check disagrees and says so.
 *
 * ## What it refuses, and why a default would be worse
 *
 * An arm that serves packs and whose artefact carries no `tau2.recall.served` is refused rather than read as
 * zero. That count is the only guard on the revert rule's "below −5pp with a served pack" branch: a zero
 * would silently disable it, and the reading would then be biased towards `UNRESOLVED` on exactly the arms
 * most likely to be harming. `reference` is exempt because it serves nothing by construction — its zero is a
 * fact rather than a default.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { threeArmReading, type ThreeArmArm, type ThreeArmContrast } from '../three-arm.js';
import type { ArmTask } from '../l4.js';
import { repoRoot, writeJson } from './lib.js';

type Row = { readonly id: string; readonly passed_all: boolean };

type ArmDocument = {
  readonly per_task?: readonly Row[];
  readonly tau2?: { readonly recall?: { readonly served?: number } };
};

type Paths = { readonly reference: string; readonly held: string; readonly live: string };

type Record_ = {
  readonly arms?: Readonly<Record<string, { readonly servedPacks: number; readonly tasks: readonly Row[] }>>;
  /** The three artefacts the rows came from, carried so a rewrite keeps the record's own provenance. */
  readonly source?: Paths;
  readonly reading?: unknown;
  readonly stateDelta?: unknown;
};

/**
 * The artefact's path, from the same variable `writeJson` reads.
 *
 * Not `repoRoot('eval/results/...')` as a literal: `POC_RESULT_DIR` redirects a self-check run's writes, and
 * a check that read the committed path while the write went elsewhere would compare a fresh reading against
 * a file nobody had written — which is the "two readers, two answers" defect this repository has paid for
 * twice already (R303, R304). The suite caught exactly that here, on the first run of `--check`.
 */
const RESULT_DIR = process.env['POC_RESULT_DIR'] ?? repoRoot('eval/results');

/**
 * The record's name, so that two grids can be checked rather than the last one overwriting the other.
 *
 * `poc-three-arm.json` was the only name, which was right while there was one grid. R308 runs the same
 * decomposition on the benchmark's own forty held-out tasks with the learn half pinned, and both readings
 * have to stay recomputable: a single file would mean the check chain validated whichever grid ran last
 * while the other's numbers kept being quoted from `history/`.
 */
function recordPath(name: string): string {
  return join(RESULT_DIR, `${name}.json`);
}

const RECORD_NAME = 'poc-three-arm';

function fail(message: string): never {
  process.stderr.write(`[three-arm] ${message}\n`);
  process.exit(1);
}

function armFrom(name: string, path: string, servesPacks: boolean): ThreeArmArm {
  let text: string;
  try {
    text = readFileSync(path, 'utf8');
  } catch {
    fail(`${name}: cannot read '${path}'`);
  }
  const document = JSON.parse(text) as ArmDocument;
  const rows = document.per_task ?? [];
  if (rows.length === 0) {
    // A file with no rows is an arm that scored nothing: it can be paired against nothing, and a reading
    // built from it would have a denominator of zero and a delta of zero — a grid that looks decided.
    fail(`${name}: '${path}' carries no per_task rows, so it is not an arm this grid can pair`);
  }
  const served = document.tau2?.recall?.served;
  if (served === undefined && servesPacks) {
    fail(
      `${name}: '${path}' carries no tau2.recall.served. That count is the only guard on the revert rule's ` +
        "'served a pack' branch, and reading it as zero would disable the branch on the arms most likely to " +
        'be harming. Re-run the arm with the driver that writes the census.',
    );
  }
  return {
    name,
    tasks: rows.map((row) => ({ id: row.id, passedAll: row.passed_all })),
    servedPacks: served ?? 0,
  };
}

function armsOf(paths: Paths): { reference: ThreeArmArm; held: ThreeArmArm; live: ThreeArmArm } {
  return {
    reference: armFrom('reference', paths.reference, false),
    held: armFrom('held', paths.held, true),
    live: armFrom('live', paths.live, true),
  };
}

function contrastRecord(contrast: ThreeArmContrast): Record<string, unknown> {
  const { comparison } = contrast;
  return {
    left: contrast.left,
    right: contrast.right,
    paired: comparison.paired,
    deltaPp: comparison.deltaPp,
    ciLowPp: comparison.ciLowPp,
    ciHighPp: comparison.ciHighPp,
    p: comparison.p,
    lost: comparison.lost,
    gained: comparison.gained,
    detectablePp: contrast.detectablePp,
    verdict: contrast.verdict.state,
    reason: contrast.verdict.reason,
  };
}

function lineOf(label: string, contrast: ThreeArmContrast): string {
  const { comparison } = contrast;
  const mde = Number.isFinite(contrast.detectablePp) ? contrast.detectablePp.toFixed(2) : 'inf';
  return (
    `[three-arm] ${label}: ${contrast.left} -> ${contrast.right} ` +
    `delta=${comparison.deltaPp.toFixed(2)}pp [${comparison.ciLowPp.toFixed(2)}, ${comparison.ciHighPp.toFixed(2)}] ` +
    `p=${comparison.p.toFixed(4)} lost=${String(comparison.lost)} gained=${String(comparison.gained)} ` +
    `mde=${mde} -> ${contrast.verdict.state}`
  );
}


/**
 * The three arms a record carries, so a reading can be re-derived from the file alone.
 *
 * Shared by `--check` and `--rewrite`: two readers of one record that disagreed about how to
 * rebuild its arms would be the "two paragraphs, two answers" defect this repository has paid for
 * more than once.
 */
function armsFromRecord(record: Record_): {
  reference: ThreeArmArm;
  held: ThreeArmArm;
  live: ThreeArmArm;
} {
  const stored = record.arms ?? {};
  const task = (row: Row): ArmTask => ({ id: row.id, passedAll: row.passed_all });
  return {
    reference: {
      name: 'reference',
      tasks: (stored['reference']?.tasks ?? []).map(task),
      servedPacks: stored['reference']?.servedPacks ?? 0,
    },
    held: {
      name: 'held',
      tasks: (stored['held']?.tasks ?? []).map(task),
      servedPacks: stored['held']?.servedPacks ?? 0,
    },
    live: {
      name: 'live',
      tasks: (stored['live']?.tasks ?? []).map(task),
      servedPacks: stored['live']?.servedPacks ?? 0,
    },
  };
}

function claimOf(
  arms: { reference: ThreeArmArm; held: ThreeArmArm; live: ThreeArmArm },
  paths: Paths,
  name: string,
): unknown {
  const reading = threeArmReading(arms);
  return {
    // The record's name is the record's id. Two grids with one id would be two documents claiming to be
    // the same object, and `--check` prints this line to say which one it validated.
    id: name,
    title: 'Three arms of one grid: what the store knows, and what choosing per request is worth',
    source: { reference: paths.reference, held: paths.held, live: paths.live },
    // The three task lists, carried so `--check` re-derives every number below from the file alone.
    arms: Object.fromEntries(
      Object.entries(arms).map(([name, arm]) => [
        name,
        {
          servedPacks: arm.servedPacks,
          tasks: arm.tasks.map((task) => ({ id: task.id, passed_all: task.passedAll })),
        },
      ]),
    ),
    reading: {
      knowledge: contrastRecord(reading.knowledge),
      selection: contrastRecord(reading.selection),
      net: contrastRecord(reading.net),
      additivityPp: reading.additivityPp,
    },
    stateDelta: reading.stateDelta,
  };
}

async function main(): Promise<void> {
  const argv = process.argv.slice(2);
  const flag = (name: string): string => {
    const index = argv.indexOf(name);
    return index === -1 ? '' : (argv[index + 1] ?? '');
  };

  // The record this invocation is about. `--record` names a stem rather than a path so the directory stays
  // `POC_RESULT_DIR`'s decision in both directions: the write and the check resolve it the same way.
  const name = flag('--record') || RECORD_NAME;
  const recordFile = recordPath(name);

  // The reading is a function of the rows, and the rows are the evidence. So when the instrument moves —
  // R309's revert rule gained a sample floor — a committed record is *recomputed* from its own rows rather
  // than hand-edited to match. `--rewrite` is the only way that runs: `--check` still refuses any record
  // whose stored numbers disagree with its rows, so a rewrite that was forgotten fails the same gate.
  if (argv.includes('--rewrite')) {
    let record: Record_;
    try {
      record = JSON.parse(readFileSync(recordFile, 'utf8')) as Record_;
    } catch {
      fail(`no reading at ${recordFile} to rewrite`);
    }
    const arms = armsFromRecord(record);
    const paths = (record.source ?? { reference: '', held: '', live: '' }) as Paths;
    await writeJson(name, claimOf(arms, paths, name));
    const dir = process.env['POC_RESULT_DIR'] ?? join('eval', 'results');
    process.stdout.write(`[three-arm] rewrote ${join(dir, `${name}.json`)} from its own rows\n`);
    return;
  }

  if (argv.includes('--check')) {
    let record: Record_;
    try {
      record = JSON.parse(readFileSync(recordFile, 'utf8')) as Record_;
    } catch {
      fail(
        `no reading at ${recordFile}. A check with nothing to check is not a pass: run the grid, then ` +
          '`pnpm eval:three-arm --write`.',
      );
    }
    const arms = armsFromRecord(record);
    const rebuilt = threeArmReading(arms);
    const fresh = JSON.stringify({
      reading: {
        knowledge: contrastRecord(rebuilt.knowledge),
        selection: contrastRecord(rebuilt.selection),
        net: contrastRecord(rebuilt.net),
        additivityPp: rebuilt.additivityPp,
      },
      stateDelta: rebuilt.stateDelta,
    });
    if (JSON.stringify({ reading: record.reading, stateDelta: record.stateDelta }) !== fresh) {
      fail(
        'the committed reading does not recompute from its own rows: the arithmetic or the artefact moved ' +
          'and the other did not',
      );
    }
    process.stdout.write(`[three-arm] ${name}: the three-arm reading recomputes to itself\n`);
    return;
  }

  const paths: Paths = { reference: flag('--reference'), held: flag('--held'), live: flag('--live') };
  if (paths.reference === '' || paths.held === '' || paths.live === '') {
    fail(
      'the grid needs three scored artefacts: --reference <poc-l4.json> --held <poc-l4.json> --live ' +
        '<poc-l4.json>. A two-arm reading is `pnpm eval:l4-pair`; a grid missing an arm reports the sum of ' +
        'two mechanisms as one',
    );
  }
  const arms = armsOf(paths);
  const reading = threeArmReading(arms);
  for (const [label, contrast] of [
    ['knowledge', reading.knowledge],
    ['selection', reading.selection],
    ['net', reading.net],
  ] as const) {
    process.stdout.write(`${lineOf(label, contrast)}\n`);
  }
  process.stdout.write(`[three-arm] additive: residue ${reading.additivityPp.toExponential(2)}pp\n`);
  if (argv.includes('--write')) {
    await writeJson(name, claimOf(arms, paths, name));
    // The directory, not the repository-relative name: `POC_RESULT_DIR` redirects a self-check run, and a
    // line that named the committed path while the bytes went elsewhere would be the log disagreeing with
    // the file system.
    const dir = process.env['POC_RESULT_DIR'] ?? join('eval', 'results');
    process.stdout.write(`[three-arm] wrote ${join(dir, `${name}.json`)}\n`);
  }
}

await main();
