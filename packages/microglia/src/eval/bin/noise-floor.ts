/**
 * The noise-floor command: repeated identical draws in, one committed noise record out.
 *
 *   tsx packages/microglia/src/eval/bin/noise-floor.ts \
 *     --replicate a/poc-l4.json --replicate b/poc-l4.json --replicate c/poc-l4.json --write
 *
 *   tsx packages/microglia/src/eval/bin/noise-floor.ts --check
 *
 * The record embeds each replicate's task rows, so `--check` re-derives the reading from the file
 * alone and a hand-edited number fails. A draw that carries no `per_task` rows is refused: an
 * average with no tasks behind it cannot be paired with another draw.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  noiseFloorLines,
  noiseFloorOf,
  noiseFloorSentence,
  type NoiseFloorReading,
  type NoiseReplicate,
} from '../noise-floor.js';
import { samplingOf, type Tau2Sampling } from '../tau2-instrument.js';
import type { ArmTask } from '../l4.js';
import { repoRoot, writeJson } from './lib.js';

const RESULT_DIR = process.env['POC_RESULT_DIR'] ?? repoRoot('eval/results');
const RECORD_NAME = 'poc-noise-floor';
const SCHEMA = 'microglia.noise-floor/1';

type Row = { readonly id: string; readonly passed_all: boolean };

type StoredReplicate = {
  readonly label: string;
  readonly source: string | null;
  readonly model: string | null;
  readonly sampling: Tau2Sampling | null;
  readonly pass4: number | null;
  readonly costUsd: number | null;
  readonly calls: number | null;
  readonly tasks: readonly Row[];
};

type Record_ = {
  readonly schema?: string;
  readonly id?: string;
  readonly source?: readonly string[];
  readonly replicates?: readonly StoredReplicate[];
  readonly reading?: NoiseFloorReading;
};

function fail(message: string): never {
  process.stderr.write(`[noise-floor] ${message}\n`);
  process.exit(1);
}

function readDocument(path: string): {
  replicate: NoiseReplicate;
  pass4: number | null;
  costUsd: number | null;
  calls: number | null;
} {
  let parsed: unknown;
  try {
    parsed = JSON.parse(readFileSync(path, 'utf8'));
  } catch (error) {
    fail(`cannot read '${path}': ${String(error).slice(0, 160)}`);
  }
  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
    fail(`'${path}' is not an artefact object`);
  }
  const doc = parsed as {
    model?: unknown;
    per_task?: unknown;
    metrics?: { pass4?: unknown };
    tau2?: { sampling?: unknown; cost?: { usd?: unknown } };
    usage?: { calls?: unknown; cost?: { usd?: unknown } };
  };
  const rows = doc.per_task;
  if (!Array.isArray(rows) || rows.length === 0) {
    fail(`'${path}' carries no per_task rows, so it is not a draw a noise floor can pair`);
  }
  const tasks: ArmTask[] = [];
  for (const row of rows) {
    if (row === null || typeof row !== 'object') fail(`'${path}' carries a malformed per_task row`);
    const entry = row as Record<string, unknown>;
    if (typeof entry['id'] !== 'string' || typeof entry['passed_all'] !== 'boolean') {
      fail(`'${path}' carries a per_task row without a string id and boolean passed_all`);
    }
    tasks.push({ id: entry['id'], passedAll: entry['passed_all'] });
  }
  const model =
    typeof doc.model === 'string' && doc.model.trim() !== '' ? doc.model : undefined;
  let sampling: Tau2Sampling | undefined;
  try {
    sampling =
      doc.tau2?.sampling === undefined
        ? undefined
        : samplingOf({ sampling: doc.tau2.sampling });
  } catch (error) {
    fail(`'${path}': ${(error as Error).message}`);
  }
  const pass4 =
    typeof doc.metrics?.pass4 === 'number' && Number.isFinite(doc.metrics.pass4)
      ? doc.metrics.pass4
      : null;
  const rawCost = doc.tau2?.cost?.usd ?? doc.usage?.cost?.usd;
  const costUsd =
    typeof rawCost === 'number' && Number.isFinite(rawCost) ? rawCost : null;
  const calls =
    typeof doc.usage?.calls === 'number' && Number.isFinite(doc.usage.calls)
      ? doc.usage.calls
      : null;
  return {
    replicate: {
      label: '',
      source: path,
      ...(model === undefined ? {} : { model }),
      ...(sampling === undefined ? {} : { sampling }),
      tasks,
    },
    pass4,
    costUsd,
    calls,
  };
}

function storedFrom(replicate: NoiseReplicate): StoredReplicate {
  return {
    label: replicate.label,
    source: replicate.source ?? null,
    model: replicate.model ?? null,
    sampling: replicate.sampling ?? null,
    pass4: null,
    costUsd: null,
    calls: null,
    tasks: replicate.tasks.map((task) => ({ id: task.id, passed_all: task.passedAll })),
  };
}

function armsFromRecord(record: Record_): NoiseReplicate[] {
  if (!Array.isArray(record.replicates) || record.replicates.length < 2) {
    fail('the record carries no replicate rows to recompute from');
  }
  return record.replicates.map((stored: StoredReplicate) => {
    if (
      typeof stored.label !== 'string' ||
      !Array.isArray(stored.tasks) ||
      stored.tasks.length === 0
    ) {
      fail('a stored replicate has no label or no task rows');
    }
    const tasks: ArmTask[] = stored.tasks.map((row) => {
      if (typeof row.id !== 'string' || typeof row.passed_all !== 'boolean') {
        fail('a stored task row has no id or no boolean passed_all');
      }
      return { id: row.id, passedAll: row.passed_all };
    });
    const model = stored.model ?? undefined;
    const sampling = stored.sampling ?? undefined;
    return {
      label: stored.label,
      ...(stored.source === null || stored.source === undefined ? {} : { source: stored.source }),
      ...(model === undefined || model === '' ? {} : { model }),
      ...(sampling === undefined ? {} : { sampling }),
      tasks,
    };
  });
}

function recordNameOf(argv: readonly string[]): string {
  const index = argv.indexOf('--record');
  if (index === -1) return RECORD_NAME;
  const value = argv[index + 1];
  if (value === undefined || value === '' || value.startsWith('--')) fail('--record needs a name');
  return value;
}

function replay(name: string): void {
  const recordFile = join(RESULT_DIR, `${name}.json`);
  let record: Record_;
  try {
    record = JSON.parse(readFileSync(recordFile, 'utf8')) as Record_;
  } catch {
    fail(`no reading at ${recordFile}. Run the replicates, then \`--write\`.`);
  }
  if (record.schema !== SCHEMA) fail(`schema is '${String(record.schema)}', expected '${SCHEMA}'`);
  let fresh: NoiseFloorReading;
  try {
    fresh = noiseFloorOf(armsFromRecord(record));
  } catch (error) {
    fail((error as Error).message);
  }
  const normalised = JSON.parse(JSON.stringify({ reading: fresh })) as { reading: unknown };
  if (JSON.stringify({ reading: record.reading }) !== JSON.stringify(normalised)) {
    fail(
      'the committed reading does not recompute from its own rows: the arithmetic or the artefact ' +
        'moved and the other did not',
    );
  }
  process.stdout.write(`[noise-floor] ${name}: the noise floor recomputes to itself\n`);
  process.stdout.write(`${noiseFloorSentence(fresh)}\n`);
}

async function main(): Promise<void> {
  const argv = process.argv.slice(2);
  const name = recordNameOf(argv);
  if (argv.includes('--check')) {
    replay(name);
    return;
  }
  const paths: string[] = [];
  for (let index = 0; index < argv.length; index += 1) {
    if (argv[index] === '--replicate') {
      const value = argv[index + 1];
      if (value === undefined || value === '') fail('--replicate needs a path');
      paths.push(value);
    }
  }
  if (paths.length < 2) {
    fail(
      `a noise floor needs at least two draws: pass --replicate <poc-l4.json> twice or more ` +
        `(read ${String(paths.length)})`,
    );
  }
  const loaded = paths.map((path) => readDocument(path));
  const replicates: NoiseReplicate[] = loaded.map((entry, index) => ({
    ...entry.replicate,
    label: `replicate-${String(index + 1)}`,
  }));
  let reading: NoiseFloorReading;
  try {
    reading = noiseFloorOf(replicates);
  } catch (error) {
    fail((error as Error).message);
  }
  for (const line of noiseFloorLines(reading)) process.stdout.write(`${line}\n`);
  process.stdout.write(`${noiseFloorSentence(reading)}\n`);

  if (argv.includes('--write')) {
    const stored: StoredReplicate[] = replicates.map((replicate, index) => ({
      ...storedFrom(replicate),
      pass4: loaded[index]?.pass4 ?? null,
      costUsd: loaded[index]?.costUsd ?? null,
      calls: loaded[index]?.calls ?? null,
    }));
    const record = {
      id: name,
      schema: SCHEMA,
      title:
        name === RECORD_NAME
          ? 'R312 — repeated identical draws: the lane’s run-to-run noise floor'
          : 'R314 — four replicated draws: the lane’s run-to-run noise floor',
      source: paths,
      replicates: stored,
      reading,
    };
    await writeJson(name, record);
    process.stdout.write(`[noise-floor] wrote ${join(RESULT_DIR, `${name}.json`)}\n`);
  }
}

await main();
