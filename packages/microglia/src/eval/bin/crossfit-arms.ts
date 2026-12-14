/**
 * The crossfit-arms command: two or more three-arm folds in, one pooled reading out.
 *
 *   tsx packages/microglia/src/eval/bin/crossfit-arms.ts \
 *     --fold official=eval/results/history/r315-official-arm- \
 *     --fold swapped=eval/results/history/r315-swapped-arm- \
 *     --record poc-crossfit-arms-r315 --write
 *
 *   tsx packages/microglia/src/eval/bin/crossfit-arms.ts --check --record poc-crossfit-arms-r315
 *
 * A `--fold label=argument` names one fold; the argument is either a directory laid out like the
 * host-arms runner (`<dir>/{reference,held,memory}/poc-l4.json`) or a prefix to which
 * `reference.json`, `held.json` and `memory.json` are appended. Each fold states the benchmark's own
 * split (`tau2.split.train` / `tau2.split.test`), so the record can check a leak and a duplicate
 * task from the arms alone. The record embeds every fold's rows and metadata, and `--check`
 * recomputes the reading from the file alone — a hand-edited number fails.
 */
import { readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import {
  crossfitArmLines,
  crossfitArmReading,
  type CrossfitArmGrid,
  type CrossfitArmReading,
} from '../crossfit-arms.js';
import { samplingOf, type Tau2Sampling } from '../tau2-instrument.js';
import type { Tau2MemoryLayerRecord } from '../memory-layer.js';
import type { ThreeArmArm } from '../three-arm.js';
import { repoRoot, writeJson } from './lib.js';

const RESULT_DIR = process.env['POC_RESULT_DIR'] ?? repoRoot('eval/results');
const RECORD_NAME = 'poc-crossfit-arms';
const SCHEMA = 'microglia.crossfit-arms/1';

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
  readonly learned: readonly string[];
  readonly tested: readonly string[];
};

type StoredFold = {
  readonly label: string;
  readonly source: Paths;
  readonly model: string | null;
  readonly sampling: Tau2Sampling | null;
  readonly layers: Layers;
  readonly learned: readonly string[];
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
  readonly folds?: readonly StoredFold[];
  readonly reading?: CrossfitArmReading;
};

function fail(message: string): never {
  process.stderr.write(`[crossfit] ${message}\n`);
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
    fail(`${where} carries no per_task rows, so it is not an arm this fold can pair`);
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

function stringList(value: unknown, where: string, allowEmpty = false): string[] {
  if (
    !Array.isArray(value) ||
    (!allowEmpty && value.length === 0) ||
    value.some((entry) => typeof entry !== 'string' || entry === '')
  ) {
    fail(`${where} is not a ${allowEmpty ? 'list' : 'non-empty list'} of task ids`);
  }
  return value as string[];
}

function splitOf(
  tau2: Record<string, unknown>,
  path: string,
  allowEmptyTrain: boolean,
): { learned: string[]; tested: string[] } {
  const split = tau2['split'];
  if (split === undefined) fail(`'${path}' carries no tau2.split, so the fold cannot say what it learned from`);
  const record = asObject(split, `'${path}': tau2.split`);
  return {
    // The reference arm opens no store, so the driver writes an empty train half on it. The fold's
    // learned half is the memory arms'; a reference that states a non-empty half must agree with it.
    learned: stringList(record['train'], `'${path}': tau2.split.train`, allowEmptyTrain),
    tested: stringList(record['test'], `'${path}': tau2.split.test`),
  };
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
  const split = splitOf(tau2, path, name === 'reference');
  const rowIds = new Set(rows.map((row) => row.id));
  const tested = new Set(split.tested);
  if (rowIds.size !== tested.size || [...rowIds].some((id) => !tested.has(id))) {
    fail(`'${path}': the scored tasks are not the split's test half`);
  }
  return { rows, served, model, sampling, layer, learned: split.learned, tested: split.tested };
}

function resolveFold(argument: string): Paths {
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
  readonly grid: CrossfitArmGrid;
  readonly stored: StoredFold;
};

function sameList(left: readonly string[], right: readonly string[]): boolean {
  if (left.length !== right.length) return false;
  const sortedLeft = [...left].sort();
  const sortedRight = [...right].sort();
  return sortedLeft.every((entry, index) => entry === sortedRight[index]);
}

function buildFold(label: string, paths: Paths): Built {
  const reference = readDocument(paths.reference, 'reference', false);
  const held = readDocument(paths.held, 'held', true);
  const live = readDocument(paths.live, 'live', true);
  const modelKeys = new Set([reference, held, live].map((doc) => (doc.model === null ? 'unstated' : doc.model)));
  if (modelKeys.size > 1) {
    fail(`fold '${label}': its arms ran different models (${[...modelKeys].join(', ')}): not one configuration`);
  }
  const samplingKeys = new Set([reference, held, live].map((doc) => samplingKey(doc.sampling)));
  if (samplingKeys.size > 1) {
    fail(`fold '${label}': its arms ran different sampling configurations (temperature/seed)`);
  }
  if (!sameList(held.learned, live.learned)) {
    fail(`fold '${label}': its arms state different learned halves: not one split`);
  }
  if (reference.learned.length > 0 && !sameList(reference.learned, held.learned)) {
    fail(`fold '${label}': the reference arm states a different learned half than the memory arms: not one split`);
  }
  if (reference.layer !== null) {
    fail(
      `fold '${label}': the reference arm opens no store, so a tau2.memoryLayer on '${paths.reference}' ` +
        'describes a layer it never used',
    );
  }
  if (layerKey(held.layer) !== layerKey(live.layer)) {
    fail(
      `fold '${label}': the two memory arms report different memory layers ` +
        `(${layerKey(held.layer)} vs ${layerKey(live.layer)}): not one configuration`,
    );
  }
  return {
    grid: {
      label,
      learned: held.learned,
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
      learned: held.learned,
      arms: {
        reference: { servedPacks: reference.served ?? 0, tasks: reference.rows },
        held: { servedPacks: held.served ?? 0, tasks: held.rows },
        live: { servedPacks: live.served ?? 0, tasks: live.rows },
      },
    },
  };
}

type FoldConfigRow = {
  readonly label: string;
  readonly model: string | null;
  readonly sampling: Tau2Sampling | null;
  readonly layers: Layers;
};

function configurationOf(rows: readonly FoldConfigRow[]): Configuration {
  const models = new Set(rows.map((row) => (row.model === null ? 'unstated' : row.model)));
  if (models.size > 1) {
    fail(`the folds ran different models (${[...models].join(', ')}): not one configuration`);
  }
  const samplings = new Set(rows.map((row) => samplingKey(row.sampling)));
  if (samplings.size > 1) {
    fail('the folds ran different sampling configurations (temperature/seed): not repeated draws of one experiment');
  }
  const layers = new Set(rows.map((row) => layerKey(row.layers.held)));
  if (layers.size > 1) {
    fail(`the folds ran different memory layers (${[...layers].join(', ')}): not one configuration`);
  }
  for (const row of rows) {
    if (row.layers.reference !== null) {
      fail(`fold '${row.label}': the reference arm opens no store, so it cannot carry a memory layer`);
    }
    if (layerKey(row.layers.held) !== layerKey(row.layers.live)) {
      fail(`fold '${row.label}': the two memory arms report different memory layers`);
    }
  }
  const first = rows[0] as FoldConfigRow;
  return { model: first.model, sampling: first.sampling, memoryLayer: first.layers.held };
}

function foldsFromRecord(record: Record_): StoredFold[] {
  if (!Array.isArray(record.folds) || record.folds.length < 2) {
    fail('the record carries no fold rows to recompute from');
  }
  return record.folds.map((stored) => {
    if (typeof stored.label !== 'string' || stored.label === '') fail('a stored fold has no label');
    if (!Array.isArray(stored.learned) || stored.learned.some((id: unknown) => typeof id !== 'string')) {
      fail(`fold '${stored.label}' carries a malformed learned list`);
    }
    const arms = stored.arms as unknown;
    const armObject = asObject(arms, `fold '${stored.label}': arms`);
    const parsedArms = {} as Record<ArmName, { servedPacks: number; tasks: Row[] }>;
    for (const name of ['reference', 'held', 'live'] as const) {
      const arm = asObject(armObject[name], `fold '${stored.label}': arm '${name}'`);
      const served = arm['servedPacks'];
      if (typeof served !== 'number' || !Number.isFinite(served) || served < 0) {
        fail(`fold '${stored.label}': arm '${name}' carries a malformed servedPacks`);
      }
      parsedArms[name] = { servedPacks: served, tasks: parseRows(arm['tasks'], `fold '${stored.label}': arm '${name}'`) };
    }
    const layersRaw = asObject(stored.layers as unknown, `fold '${stored.label}': layers`);
    const layers: Layers = {
      reference: parseLayer(layersRaw['reference'], `fold '${stored.label}': layers`),
      held: parseLayer(layersRaw['held'], `fold '${stored.label}': layers`),
      live: parseLayer(layersRaw['live'], `fold '${stored.label}': layers`),
    };
    const model = typeof stored.model === 'string' && stored.model.trim() !== '' ? stored.model : null;
    const sampling = stored.sampling === null || stored.sampling === undefined ? null : stored.sampling;
    if (sampling !== null) {
      try {
        samplingOf({ sampling });
      } catch (error) {
        fail(`fold '${stored.label}': ${(error as Error).message}`);
      }
    }
    return { label: stored.label, source: stored.source, model, sampling, layers, learned: stored.learned, arms: parsedArms };
  });
}

function gridOf(stored: StoredFold): CrossfitArmGrid {
  const arm = (name: ArmName): ThreeArmArm => ({
    name,
    tasks: stored.arms[name].tasks.map((row) => ({ id: row.id, passedAll: row.passed_all })),
    servedPacks: stored.arms[name].servedPacks,
  });
  return {
    label: stored.label,
    learned: stored.learned,
    reference: arm('reference'),
    held: arm('held'),
    live: arm('live'),
  };
}

function claimOf(
  name: string,
  sources: readonly Paths[],
  configuration: Configuration,
  stored: readonly StoredFold[],
  reading: CrossfitArmReading,
): Record_ {
  return {
    schema: SCHEMA,
    id: name,
    source: sources,
    configuration,
    folds: stored,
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
      fail(`no reading at ${recordFile}. A check with nothing to check is not a pass: run the cross-fit, then --write.`);
    }
    if (record.schema !== SCHEMA) {
      fail(`'${recordFile}' is not a ${SCHEMA} record`);
    }
    const stored = foldsFromRecord(record);
    const configuration = configurationOf(
      stored.map((entry) => ({ label: entry.label, model: entry.model, sampling: entry.sampling, layers: entry.layers })),
    );
    let reading: CrossfitArmReading;
    try {
      reading = crossfitArmReading(stored.map(gridOf));
    } catch (error) {
      fail((error as Error).message);
    }
    const fresh = JSON.stringify({ configuration, reading });
    if (fresh !== JSON.stringify({ configuration: record.configuration, reading: record.reading })) {
      fail(
        'the committed reading does not recompute from its own rows: the arithmetic or the artefact moved ' +
          'and the other did not',
      );
    }
    process.stdout.write(`[crossfit] ${name}: the cross-fit recomputes to itself\n`);
    return;
  }

  const foldArgs: { label: string; argument: string }[] = [];
  for (let index = 0; index < argv.length; index += 1) {
    if (argv[index] === '--fold') {
      const value = argv[index + 1];
      if (value === undefined || value === '') fail('--fold needs a label and a directory or file prefix, as label=path');
      const separator = value.indexOf('=');
      if (separator <= 0 || separator === value.length - 1) {
        fail(`--fold '${value}' needs a label and a directory or file prefix, as label=path`);
      }
      foldArgs.push({ label: value.slice(0, separator), argument: value.slice(separator + 1) });
      index += 1;
    }
  }
  if (foldArgs.length < 2) {
    fail(`a cross-fit needs at least two --fold arguments, read ${String(foldArgs.length)}`);
  }
  const built = foldArgs.map((entry) => buildFold(entry.label, resolveFold(entry.argument)));
  const stored = built.map((entry) => entry.stored);
  const configuration = configurationOf(
    stored.map((entry) => ({ label: entry.label, model: entry.model, sampling: entry.sampling, layers: entry.layers })),
  );
  let reading: CrossfitArmReading;
  try {
    reading = crossfitArmReading(built.map((entry) => entry.grid));
  } catch (error) {
    fail((error as Error).message);
  }
  for (const line of crossfitArmLines(reading)) process.stdout.write(`${line}\n`);
  process.stdout.write(
    `[crossfit] ${String(reading.folds.length)} fold(s), ${String(reading.tasks)}/${String(reading.universe)} task(s), ` +
      `additivity residue ${reading.additivityPp.toExponential(2)}pp, configuration model=${configuration.model ?? 'unstated'} ` +
      `sampling=${configuration.sampling === null ? 'none' : samplingKey(configuration.sampling)} ` +
      `layer=${layerKey(configuration.memoryLayer)}\n`,
  );
  if (argv.includes('--write')) {
    await writeJson(name, claimOf(name, built.map((entry) => entry.stored.source), configuration, stored, reading));
    process.stdout.write(`[crossfit] wrote ${join(RESULT_DIR, `${name}.json`)}\n`);
  }
}

await main();
