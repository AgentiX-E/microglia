/**
 * The replicate-aggregate command: R replicated three-arm grids in, one recomputable record out.
 *
 *   tsx packages/microglia/src/eval/bin/replicate-aggregate.ts \
 *     --grid eval/results/history/r312-rep1-arm- \
 *     --grid eval/results/history/r312-rep2-arm- \
 *     --grid eval/results/history/r312-rep3-arm- \
 *     --record poc-replicate-aggregate-r312 --write
 *
 *   tsx packages/microglia/src/eval/bin/replicate-aggregate.ts --check --record poc-replicate-aggregate-r312
 *
 * A `--grid` argument is either a directory laid out like the host-arms runner
 * (`<dir>/{reference,held,memory}/poc-l4.json`) or a prefix to which `reference.json`, `held.json` and
 * `memory.json` are appended (the committed `history/` naming). Every grid must describe one
 * configuration: one model, one sampling block, one memory layer. The record embeds every grid's rows
 * and metadata, so `--check` re-derives the reading from the file alone and a hand-edited number fails.
 */
import { readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import {
  aggregateLines,
  replicateAggregateReading,
  type AggregateGrid,
  type ReplicateAggregateReading,
} from '../replicate-aggregate.js';
import { samplingOf, type Tau2Sampling } from '../tau2-instrument.js';
import type { Tau2MemoryLayerRecord } from '../memory-layer.js';
import type { ArmTask } from '../l4.js';
import type { ThreeArmArm } from '../three-arm.js';
import { repoRoot, writeJson } from './lib.js';

const RESULT_DIR = process.env['POC_RESULT_DIR'] ?? repoRoot('eval/results');
const RECORD_NAME = 'poc-replicate-aggregate';
const SCHEMA = 'microglia.replicate-aggregate/1';

type ArmName = 'reference' | 'held' | 'live';
type Row = { readonly id: string; readonly passed_all: boolean };
type Paths = { readonly reference: string; readonly held: string; readonly live: string };
type Layers = { readonly reference: Tau2MemoryLayerRecord | null; readonly held: Tau2MemoryLayerRecord | null; readonly live: Tau2MemoryLayerRecord | null };

type ArmDocument = {
  readonly rows: readonly Row[];
  readonly served: number | undefined;
  readonly model: string | null;
  readonly sampling: Tau2Sampling | null;
  readonly layer: Tau2MemoryLayerRecord | null;
};

type StoredReplicate = {
  readonly label: string;
  readonly source: Paths;
  readonly model: string | null;
  readonly sampling: Tau2Sampling | null;
  readonly layers: Layers;
  readonly arms: Readonly<Record<ArmName, { readonly servedPacks: number; readonly tasks: readonly Row[] }>>;
};

type Configuration = {
  readonly model: string | null;
  readonly sampling: Tau2Sampling | null;
  readonly memoryLayer: Tau2MemoryLayerRecord | null;
};

type Record_ = {
  readonly schema?: string;
  readonly id?: string;
  readonly source?: readonly Paths[];
  readonly configuration?: Configuration;
  readonly replicates?: readonly StoredReplicate[];
  readonly reading?: ReplicateAggregateReading;
};

function fail(message: string): never {
  process.stderr.write(`[aggregate] ${message}\n`);
  process.exit(1);
}

function asObject(value: unknown, what: string): Record<string, unknown> {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    fail(`${what} is not an object`);
  }
  return value as Record<string, unknown>;
}

function parseRows(value: unknown, where: string): Row[] {
  if (!Array.isArray(value) || value.length === 0) {
    fail(`${where} carries no per_task rows, so it is not an arm this grid can pair`);
  }
  return value.map((row) => {
    const entry = asObject(row, `${where}: a per_task row`);
    if (typeof entry['id'] !== 'string' || typeof entry['passed_all'] !== 'boolean') {
      fail(`${where} carries a per_task row without a string id and boolean passed_all`);
    }
    return { id: entry['id'], passed_all: entry['passed_all'] };
  });
}

function parseLayer(value: unknown, where: string): Tau2MemoryLayerRecord | null {
  if (value === undefined || value === null) return null;
  const layer = asObject(value, `${where}: tau2.memoryLayer`);
  const kind = layer['kind'];
  const storage = layer['storage'];
  const admit = layer['admit'];
  if (kind === 'embedded' && storage === 'MemoryJournal' && admit === null) {
    return { kind: 'embedded', storage: 'MemoryJournal', admit: null };
  }
  if (kind === 'cortex' && storage === 'SqliteStorage' && typeof admit === 'number' && Number.isFinite(admit) && admit >= 0 && admit <= 1) {
    return { kind: 'cortex', storage: 'SqliteStorage', admit };
  }
  fail(`${where}: tau2.memoryLayer is neither an embedded MemoryJournal nor a cortex SqliteStorage record`);
}

function layerKey(layer: Tau2MemoryLayerRecord | null): string {
  return layer === null ? 'none' : `${layer.kind}|${layer.storage}|${layer.admit === null ? 'none' : String(layer.admit)}`;
}

function samplingKey(sampling: Tau2Sampling | null): string {
  return sampling === null
    ? 'none'
    : `${sampling.temperature === null ? 'default' : String(sampling.temperature)}|${String(sampling.seed)}`;
}

function readDocument(path: string, name: ArmName, servesPacks: boolean): ArmDocument {
  let parsed: unknown;
  try {
    parsed = JSON.parse(readFileSync(path, 'utf8'));
  } catch (error) {
    fail(`cannot read '${path}': ${String(error).slice(0, 160)}`);
  }
  const doc = asObject(parsed, `'${path}'`);
  const rows = parseRows(doc['per_task'], `'${path}'`);
  const tau2 = doc['tau2'] === undefined ? {} : asObject(doc['tau2'], `'${path}': tau2`);
  const recall = tau2['recall'] === undefined ? undefined : asObject(tau2['recall'], `'${path}': tau2.recall`);
  const rawServed = recall?.['served'];
  if (rawServed !== undefined && (typeof rawServed !== 'number' || !Number.isFinite(rawServed) || rawServed < 0)) {
    fail(`'${path}' carries a malformed tau2.recall.served`);
  }
  const served = rawServed as number | undefined;
  if (served === undefined && servesPacks) {
    fail(
      `${name}: '${path}' carries no tau2.recall.served. That count is the only guard on the revert rule's ` +
        "'served a pack' branch, and reading it as zero would disable the branch on the arms most likely to " +
        'be harming. Re-run the arm with the driver that writes the census.',
    );
  }
  const model = typeof doc['model'] === 'string' && doc['model'].trim() !== '' ? doc['model'].trim() : null;
  let sampling: Tau2Sampling | null = null;
  if (tau2['sampling'] !== undefined) {
    try {
      sampling = samplingOf({ sampling: tau2['sampling'] }) ?? null;
    } catch (error) {
      fail(`'${path}': ${(error as Error).message}`);
    }
  }
  const layer = parseLayer(tau2['memoryLayer'], `'${path}'`);
  return { rows, served, model, sampling, layer };
}

function resolveGrid(argument: string): Paths {
  let isDirectory = false;
  try {
    isDirectory = statSync(argument).isDirectory();
  } catch {
    isDirectory = false;
  }
  if (isDirectory) {
    return {
      reference: join(argument, 'reference', 'poc-l4.json'),
      held: join(argument, 'held', 'poc-l4.json'),
      live: join(argument, 'memory', 'poc-l4.json'),
    };
  }
  return {
    reference: `${argument}reference.json`,
    held: `${argument}held.json`,
    live: `${argument}memory.json`,
  };
}

type Built = {
  readonly grid: AggregateGrid;
  readonly stored: StoredReplicate;
};

function buildGrid(label: string, paths: Paths): Built {
  const reference = readDocument(paths.reference, 'reference', false);
  const held = readDocument(paths.held, 'held', true);
  const live = readDocument(paths.live, 'live', true);
  const modelKeys = new Set([reference, held, live].map((doc) => (doc.model === null ? 'unstated' : doc.model)));
  if (modelKeys.size > 1) {
    fail(`grid '${label}': its arms ran different models (${[...modelKeys].join(', ')}): not one configuration`);
  }
  const samplingKeys = new Set([reference, held, live].map((doc) => samplingKey(doc.sampling)));
  if (samplingKeys.size > 1) {
    fail(`grid '${label}': its arms ran different sampling configurations (temperature/seed)`);
  }
  if (reference.layer !== null) {
    fail(
      `grid '${label}': the reference arm opens no store, so a tau2.memoryLayer on '${paths.reference}' ` +
        'describes a layer it never used',
    );
  }
  if (layerKey(held.layer) !== layerKey(live.layer)) {
    fail(
      `grid '${label}': the two memory arms report different memory layers ` +
        `(${layerKey(held.layer)} vs ${layerKey(live.layer)}): not one configuration`,
    );
  }
  return {
    grid: {
      label,
      reference: { name: 'reference', tasks: reference.rows.map((row) => ({ id: row.id, passedAll: row.passed_all })), servedPacks: reference.served ?? 0 },
      held: { name: 'held', tasks: held.rows.map((row) => ({ id: row.id, passedAll: row.passed_all })), servedPacks: held.served ?? 0 },
      live: { name: 'live', tasks: live.rows.map((row) => ({ id: row.id, passedAll: row.passed_all })), servedPacks: live.served ?? 0 },
    },
    stored: {
      label,
      source: paths,
      model: held.model,
      sampling: held.sampling,
      layers: { reference: reference.layer, held: held.layer, live: live.layer },
      arms: {
        reference: { servedPacks: reference.served ?? 0, tasks: reference.rows },
        held: { servedPacks: held.served ?? 0, tasks: held.rows },
        live: { servedPacks: live.served ?? 0, tasks: live.rows },
      },
    },
  };
}

/**
 * Check that every document in the record describes one configuration, and derive that configuration.
 *
 * Shared by the write path (on freshly read arms) and `--check` (on embedded metadata): two readers of
 * one record that disagreed about what "one configuration" means would be the two-answers defect this
 * repository has paid for more than once.
 */
type GridConfigRow = {
  readonly label: string;
  readonly model: string | null;
  readonly sampling: Tau2Sampling | null;
  readonly layers: Layers;
};

/**
 * Check that every grid in the record describes one configuration, and derive that configuration.
 *
 * Shared by the write path (on freshly read arms) and `--check` (on embedded metadata): two readers of
 * one record that disagreed about what "one configuration" means would be the two-answers defect this
 * repository has paid for more than once.
 */
function configurationOf(rows: readonly GridConfigRow[]): Configuration {
  const models = new Set(rows.map((row) => (row.model === null ? 'unstated' : row.model)));
  if (models.size > 1) {
    fail(`the grids ran different models (${[...models].join(', ')}): not one configuration`);
  }
  const samplings = new Set(rows.map((row) => samplingKey(row.sampling)));
  if (samplings.size > 1) {
    fail('the grids ran different sampling configurations (temperature/seed): not repeated draws of one experiment');
  }
  const layers = new Set(rows.map((row) => layerKey(row.layers.held)));
  if (layers.size > 1) {
    fail(`the grids ran different memory layers (${[...layers].join(', ')}): not one configuration`);
  }
  for (const row of rows) {
    if (row.layers.reference !== null) {
      fail(`grid '${row.label}': the reference arm opens no store, so it cannot carry a memory layer`);
    }
    if (layerKey(row.layers.held) !== layerKey(row.layers.live)) {
      fail(`grid '${row.label}': the two memory arms report different memory layers`);
    }
  }
  const first = rows[0] as GridConfigRow;
  return { model: first.model, sampling: first.sampling, memoryLayer: first.layers.held };
}

function replicatesFromRecord(record: Record_): StoredReplicate[] {
  if (!Array.isArray(record.replicates) || record.replicates.length < 2) {
    fail('the record carries no replicate rows to recompute from');
  }
  return record.replicates.map((stored) => {
    if (typeof stored.label !== 'string' || stored.label === '') fail('a stored replicate has no label');
    const arms = stored.arms as unknown;
    const armObject = asObject(arms, `replicate '${stored.label}': arms`);
    const parsedArms = {} as Record<ArmName, { servedPacks: number; tasks: Row[] }>;
    for (const name of ['reference', 'held', 'live'] as const) {
      const arm = asObject(armObject[name], `replicate '${stored.label}': arm '${name}'`);
      const served = arm['servedPacks'];
      if (typeof served !== 'number' || !Number.isFinite(served) || served < 0) {
        fail(`replicate '${stored.label}': arm '${name}' carries a malformed servedPacks`);
      }
      parsedArms[name] = { servedPacks: served, tasks: parseRows(arm['tasks'], `replicate '${stored.label}': arm '${name}'`) };
    }
    const layersRaw = asObject(stored.layers as unknown, `replicate '${stored.label}': layers`);
    const layers: Layers = {
      reference: parseLayer(layersRaw['reference'], `replicate '${stored.label}': layers`),
      held: parseLayer(layersRaw['held'], `replicate '${stored.label}': layers`),
      live: parseLayer(layersRaw['live'], `replicate '${stored.label}': layers`),
    };
    const model = typeof stored.model === 'string' && stored.model.trim() !== '' ? stored.model : null;
    const sampling = stored.sampling === null || stored.sampling === undefined ? null : stored.sampling;
    if (sampling !== null) {
      try {
        samplingOf({ sampling });
      } catch (error) {
        fail(`replicate '${stored.label}': ${(error as Error).message}`);
      }
    }
    return { label: stored.label, source: stored.source as Paths, model, sampling, layers, arms: parsedArms };
  });
}

function gridOf(stored: StoredReplicate): AggregateGrid {
  const arm = (name: ArmName): ThreeArmArm => ({
    name,
    tasks: stored.arms[name].tasks.map((row) => ({ id: row.id, passedAll: row.passed_all })),
    servedPacks: stored.arms[name].servedPacks,
  });
  return { label: stored.label, reference: arm('reference'), held: arm('held'), live: arm('live') };
}

function claimOf(
  name: string,
  sources: readonly Paths[],
  configuration: Configuration,
  stored: readonly StoredReplicate[],
  reading: ReplicateAggregateReading,
): Record_ {
  return {
    schema: SCHEMA,
    id: name,
    source: sources,
    configuration,
    replicates: stored,
    reading,
  };
}

async function main(): Promise<void> {
  const argv = process.argv.slice(2);
  const flag = (name: string): string => {
    const index = argv.indexOf(name);
    return index === -1 ? '' : (argv[index + 1] ?? '');
  };
  const name = flag('--record') || RECORD_NAME;
  const recordFile = join(RESULT_DIR, `${name}.json`);

  if (argv.includes('--check')) {
    let record: Record_;
    try {
      record = JSON.parse(readFileSync(recordFile, 'utf8')) as Record_;
    } catch {
      fail(`no reading at ${recordFile}. A check with nothing to check is not a pass: run the aggregate, then --write.`);
    }
    if (record.schema !== SCHEMA) {
      fail(`'${recordFile}' is not a ${SCHEMA} record`);
    }
    const stored = replicatesFromRecord(record);
    const configuration = configurationOf(
      stored.map((entry) => ({ label: entry.label, model: entry.model, sampling: entry.sampling, layers: entry.layers })),
    );
    const reading = replicateAggregateReading(stored.map(gridOf));
    const fresh = JSON.stringify({ configuration, reading });
    if (fresh !== JSON.stringify({ configuration: record.configuration, reading: record.reading })) {
      fail(
        'the committed reading does not recompute from its own rows: the arithmetic or the artefact moved ' +
          'and the other did not',
      );
    }
    process.stdout.write(`[aggregate] ${name}: the replicate aggregate recomputes to itself\n`);
    return;
  }

  const gridArgs: string[] = [];
  for (let index = 0; index < argv.length; index += 1) {
    if (argv[index] === '--grid') {
      const value = argv[index + 1];
      if (value === undefined || value === '') fail('--grid needs a directory or a file prefix');
      gridArgs.push(value);
      index += 1;
    }
  }
  if (gridArgs.length < 2) {
    fail(`an aggregate needs at least two --grid arguments, read ${String(gridArgs.length)}`);
  }
  const built = gridArgs.map((argument, index) => buildGrid(`replicate-${String(index + 1)}`, resolveGrid(argument)));
  const stored = built.map((entry) => entry.stored);
  const configuration = configurationOf(
    stored.map((entry) => ({ label: entry.label, model: entry.model, sampling: entry.sampling, layers: entry.layers })),
  );
  const reading = replicateAggregateReading(built.map((entry) => entry.grid));
  for (const line of aggregateLines(reading)) process.stdout.write(`${line}\n`);
  process.stdout.write(
    `[aggregate] ${String(reading.replicates)} grids x ${String(reading.tasks)} task(s), additivity residue ` +
      `${reading.additivityPp.toExponential(2)}pp, configuration model=${configuration.model ?? 'unstated'} ` +
      `sampling=${configuration.sampling === null ? 'none' : samplingKey(configuration.sampling)} ` +
      `layer=${layerKey(configuration.memoryLayer)}\n`,
  );
  if (argv.includes('--write')) {
    await writeJson(name, claimOf(name, built.map((entry) => entry.stored.source), configuration, stored, reading));
    process.stdout.write(`[aggregate] wrote ${join(RESULT_DIR, `${name}.json`)}\n`);
  }
}

await main();
