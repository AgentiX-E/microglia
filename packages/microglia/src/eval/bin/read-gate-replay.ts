/**
 * Read-gate replay command: six committed fold records in, one recomputable replay out.
 *
 *   pnpm eval:read-gate-replay -- --derive
 *   pnpm eval:read-gate-replay -- --record poc-read-gate-replay-r480 --write
 *   pnpm eval:read-gate-replay -- --check --record poc-read-gate-replay-r480
 *
 * `--derive` rebuilds the compact fixture from the six fold records (each fold hashed by sha256).
 * `--check` rebuilds the record from the fixture bytes, refuses a drifted record, and re-hashes
 * every fold record it names so a changed fold cannot pass silently.
 */
import { readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import {
  READ_GATE_REPLAY_SCHEMA,
  buildReadGateReplay,
  checkReadGateReplay,
  readGateReplayLines,
  replaySha256Hex,
  type ReadGateReplayInput,
  type ReadGateReplayRecord,
  type ReplayConfig,
  type ReplayFold,
  type ReplayGrid,
  type ReplayItem,
} from '../read-gate-replay.js';
import { repoRoot } from './lib.js';

const RESULT_DIR = process.env['POC_REPLAY_RESULT_DIR'] ?? process.env['POC_RESULT_DIR'] ?? repoRoot('eval/results');
const FIXTURE = process.env['POC_REPLAY_FIXTURE'] ?? repoRoot('eval/fixtures/read-gate-replay.json');
const FIXTURE_REL = 'eval/fixtures/read-gate-replay.json';
const RECORD_NAME = 'poc-read-gate-replay-r480';

const FOLD_LIST = [
  'poc-l4-pair-official',
  'poc-l4-pair-r152',
  'poc-l4-pair-r152c',
  'poc-l4-pair-r198',
  'poc-l4-pair-swapped',
  'poc-l4-pair',
] as const;

const CONFIG: ReplayConfig = { minTreatmentEffect: 0.05, harmTolerance: 0.05, minEpisodes: 1 };

const GRID: ReplayGrid = {
  minTreatmentEffects: [0, 0.05, 0.1, 0.15, 0.2, 0.25, 0.3, 0.35, 0.4],
  harmTolerances: [0, 0.05, 0.1, 0.2],
  minEpisodes: [1, 2, 3, 5, 8],
};

type FoldStored = {
  readonly comparison?: { readonly paired?: number; readonly deltaPp?: number };
  readonly serveYield?: { readonly renders?: number; readonly repairs?: number; readonly breaks?: number };
  readonly attribution?: { readonly items?: readonly { readonly id?: string; readonly episodes?: number; readonly kept?: number; readonly broke?: number }[] };
};

function fail(message: string): never {
  process.stderr.write(`[read-gate-replay] ${message}\n`);
  process.exit(1);
}

function readText(path: string, name: string): string {
  try {
    return readFileSync(path, 'utf8');
  } catch {
    fail(`cannot read ${name} ${path}`);
  }
}

function parseJson(text: string, name: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    fail(`${name} is not JSON`);
  }
}

function requireNumber(value: unknown, name: string): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) fail(`missing numeric ${name}`);
  return value;
}

function foldFromFile(name: string): ReplayFold {
  const path = join(repoRoot('eval/results'), `${name}.json`);
  const text = readText(path, `fold record ${name}`);
  const stored = parseJson(text, `fold record ${name}`) as FoldStored;
  const paired = requireNumber(stored.comparison?.paired, `${name}.comparison.paired`);
  const deltaPp = requireNumber(stored.comparison?.deltaPp, `${name}.comparison.deltaPp`);
  const renders = requireNumber(stored.serveYield?.renders, `${name}.serveYield.renders`);
  const repairs = requireNumber(stored.serveYield?.repairs, `${name}.serveYield.repairs`);
  const breaks = requireNumber(stored.serveYield?.breaks, `${name}.serveYield.breaks`);
  const rawItems = stored.attribution?.items;
  if (!Array.isArray(rawItems) || rawItems.length === 0) fail(`${name} has no attributed items`);
  const items: ReplayItem[] = rawItems.map((item) => ({
    id: String(item.id ?? ''),
    episodes: requireNumber(item.episodes, `${name} item episodes`),
    kept: requireNumber(item.kept, `${name} item kept`),
    broke: requireNumber(item.broke, `${name} item broke`),
  }));
  return {
    id: name,
    record: `eval/results/${name}.json`,
    recordSha256: replaySha256Hex(text),
    paired,
    renders,
    repairs,
    breaks,
    deltaPp,
    items,
  };
}

function deriveFixture(): void {
  const folds = FOLD_LIST.map(foldFromFile);
  const body = {
    schema: READ_GATE_REPLAY_SCHEMA,
    config: CONFIG,
    grid: GRID,
    folds,
  };
  mkdirSync(dirname(FIXTURE), { recursive: true });
  writeFileSync(FIXTURE, `${JSON.stringify(body, null, 2)}\n`, 'utf8');
  process.stdout.write(`[read-gate-replay] derived ${FIXTURE} from ${folds.length} fold records\n`);
}

function inputFromFixture(): ReadGateReplayInput {
  const text = readText(FIXTURE, 'fixture');
  const parsed = parseJson(text, 'fixture') as Omit<ReadGateReplayInput, 'source'>;
  return {
    ...parsed,
    source: { path: FIXTURE_REL, sha256: replaySha256Hex(text) },
  };
}

function verifyFoldHashes(input: ReadGateReplayInput): void {
  for (const fold of input.folds) {
    const path = join(repoRoot('.'), fold.record);
    let text: string;
    try {
      text = readFileSync(path, 'utf8');
    } catch {
      fail(`fold record ${fold.record} named by the fixture is missing`);
    }
    if (replaySha256Hex(text) !== fold.recordSha256) {
      fail(`fold record ${fold.record} changed since the fixture was derived; re-derive it`);
    }
  }
}

async function main(): Promise<void> {
  const argv = process.argv.slice(2);
  const flag = (name: string): string => {
    const index = argv.indexOf(name);
    return index === -1 ? '' : (argv[index + 1] ?? '');
  };
  if (argv.includes('--derive')) {
    deriveFixture();
    return;
  }
  const name = flag('--record') || RECORD_NAME;
  const recordFile = join(RESULT_DIR, `${name}.json`);
  const input = inputFromFixture();
  verifyFoldHashes(input);

  if (argv.includes('--check')) {
    let stored: unknown;
    try {
      stored = JSON.parse(readFileSync(recordFile, 'utf8'));
    } catch {
      fail(`no record at ${recordFile}. A check with nothing to check is not a pass: write it first.`);
    }
    const record = stored as ReadGateReplayRecord;
    if (record.schema !== READ_GATE_REPLAY_SCHEMA) {
      fail(`'${recordFile}' is not a ${READ_GATE_REPLAY_SCHEMA} record`);
    }
    try {
      checkReadGateReplay(record, input);
    } catch (error) {
      fail((error as Error).message);
    }
    process.stdout.write(`[read-gate-replay] ${name}: the replay recomputes to itself\n`);
    return;
  }

  let record: ReadGateReplayRecord;
  try {
    record = buildReadGateReplay(input);
  } catch (error) {
    fail((error as Error).message);
  }
  for (const line of readGateReplayLines(record)) process.stdout.write(`${line}\n`);
  if (argv.includes('--write')) {
    mkdirSync(dirname(recordFile), { recursive: true });
    writeFileSync(recordFile, `${JSON.stringify(record, null, 2)}\n`, 'utf8');
    process.stdout.write(`[read-gate-replay] wrote ${recordFile}\n`);
  }
}

await main();
