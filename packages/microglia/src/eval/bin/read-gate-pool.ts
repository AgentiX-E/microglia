/**
 * Coarsening-ladder audit command: committed folds plus recovered item features in, one recomputable
 *
 *   pnpm eval:read-gate-pool -- --derive
 *   pnpm eval:read-gate-pool -- --record poc-read-gate-pool-r482 --write
 *   pnpm eval:read-gate-pool -- --check --record poc-read-gate-pool-r482
 *
 * `--derive` merges the six folds and the gate from the R481 fixture with the recovered feature rows
 * into this module's fixture. `--check` rebuilds the record from the fixture bytes, refuses a drifted
 * record, and re-hashes every fold record named by the fixture.
 */
import { createHash } from 'node:crypto';
import { readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import {
  READ_GATE_POOL_SCHEMA,
  buildReadGatePool,
  checkReadGatePool,
  readGatePoolLines,
  type ItemFeature,
  type ReadGatePoolInput,
  type ReadGatePoolRecord,
} from '../read-gate-pool.js';
import type { ReplayConfig, ReplayFold } from '../read-gate-replay.js';
import { repoRoot } from './lib.js';

const RESULT_DIR = process.env['POC_POOL_RESULT_DIR'] ?? process.env['POC_RESULT_DIR'] ?? repoRoot('eval/results');
const FIXTURE = process.env['POC_POOL_FIXTURE'] ?? repoRoot('eval/fixtures/read-gate-pool.json');
const FIXTURE_REL = 'eval/fixtures/read-gate-pool.json';
const POWER_FIXTURE = repoRoot('eval/fixtures/read-gate-power.json');
const FEATURES_FIXTURE = repoRoot('eval/fixtures/read-gate-pool-features.json');
const RECORD_NAME = 'poc-read-gate-pool-r482';

const PERMUTATION = { replications: 2000, seed: 482 } as const;

type PowerFixture = {
  readonly gate: ReplayConfig;
  readonly folds: readonly ReplayFold[];
};

type FeaturesFixture = {
  readonly schema: string;
  readonly items: readonly ItemFeature[];
};

function fail(message: string): never {
  process.stderr.write(`[read-gate-pool] ${message}\n`);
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

function createSha(text: string): string {
  return createHash('sha256').update(text).digest('hex');
}

function deriveFixture(): void {
  const power = parseJson(readText(POWER_FIXTURE, 'power fixture'), 'power fixture') as PowerFixture;
  const features = parseJson(readText(FEATURES_FIXTURE, 'features fixture'), 'features fixture') as FeaturesFixture;
  if (features.schema !== 'microglia.read-gate-pool-features/1') {
    fail(`features fixture must be microglia.read-gate-pool-features/1, found ${features.schema}`);
  }
  const body = {
    schema: READ_GATE_POOL_SCHEMA,
    gate: power.gate,
    folds: power.folds,
    features: features.items,
    permutation: PERMUTATION,
  };
  mkdirSync(dirname(FIXTURE), { recursive: true });
  writeFileSync(FIXTURE, `${JSON.stringify(body, null, 2)}\n`, 'utf8');
  process.stdout.write(`[read-gate-pool] derived ${FIXTURE} from the R481 folds and the recovered features\n`);
}

function inputFromFixture(): ReadGatePoolInput {
  const text = readText(FIXTURE, 'fixture');
  const parsed = parseJson(text, 'fixture') as Omit<ReadGatePoolInput, 'source'>;
  return { ...parsed, source: { path: FIXTURE_REL, sha256: createSha(text) } };
}

function verifyFoldHashes(input: ReadGatePoolInput): void {
  for (const fold of input.folds) {
    const path = join(repoRoot('.'), fold.record);
    let text: string;
    try {
      text = readFileSync(path, 'utf8');
    } catch {
      fail(`fold record ${fold.record} named by the fixture is missing`);
    }
    if (createSha(text) !== fold.recordSha256) {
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
    const record = stored as ReadGatePoolRecord;
    if (record.schema !== READ_GATE_POOL_SCHEMA) {
      fail(`'${recordFile}' is not a ${READ_GATE_POOL_SCHEMA} record`);
    }
    try {
      checkReadGatePool(record, input);
    } catch (error) {
      fail((error as Error).message);
    }
    process.stdout.write(`[read-gate-pool] ${name}: the coarsening ladder recomputes to itself\n`);
    return;
  }

  let record: ReadGatePoolRecord;
  try {
    record = buildReadGatePool(input);
  } catch (error) {
    fail((error as Error).message);
  }
  for (const line of readGatePoolLines(record)) process.stdout.write(`${line}\n`);
  if (argv.includes('--write')) {
    mkdirSync(dirname(recordFile), { recursive: true });
    writeFileSync(recordFile, `${JSON.stringify(record, null, 2)}\n`, 'utf8');
    process.stdout.write(`[read-gate-pool] wrote ${recordFile}\n`);
  }
}

await main();
