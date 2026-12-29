/**
 * Read-gate power audit command: the committed folds plus the registered dispatch design in, one
 * recomputable power record out.
 *
 *   pnpm eval:read-gate-power -- --derive
 *   pnpm eval:read-gate-power -- --record poc-read-gate-power-r481 --write
 *   pnpm eval:read-gate-power -- --check --record poc-read-gate-power-r481
 *
 * `--derive` copies the six folds from the R480 fixture into this module's fixture. `--check`
 * rebuilds the record from the fixture bytes, refuses a drifted record, and re-hashes every fold
 * record it names so a changed fold cannot pass silently.
 */
import { createHash } from 'node:crypto';
import { readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import {
  READ_GATE_POWER_SCHEMA,
  buildReadGatePower,
  checkReadGatePower,
  readGatePowerLines,
  type ReadGatePowerInput,
  type ReadGatePowerRecord,
} from '../read-gate-power.js';
import type { ReplayConfig, ReplayFold } from '../read-gate-replay.js';
import { repoRoot } from './lib.js';

const RESULT_DIR = process.env['POC_POWER_RESULT_DIR'] ?? process.env['POC_RESULT_DIR'] ?? repoRoot('eval/results');
const FIXTURE = process.env['POC_POWER_FIXTURE'] ?? repoRoot('eval/fixtures/read-gate-power.json');
const FIXTURE_REL = 'eval/fixtures/read-gate-power.json';
const REPLAY_FIXTURE = repoRoot('eval/fixtures/read-gate-replay.json');
const RECORD_NAME = 'poc-read-gate-power-r481';

const SIMULATION = { replications: 1000, seed: 481 } as const;
const PLANNED = {
  tasks: 114,
  trialsPerTask: 4,
  arms: 2,
  perTrajectoryUsd: 0.00558,
  cnyPerUsd: 7.2,
} as const;
const EFFECTS_PP = [1, 2, 3, 5] as const;

type ReplayFixture = {
  readonly config: ReplayConfig;
  readonly folds: readonly ReplayFold[];
};

function fail(message: string): never {
  process.stderr.write(`[read-gate-power] ${message}\n`);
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

function deriveFixture(): void {
  const replay = parseJson(readText(REPLAY_FIXTURE, 'replay fixture'), 'replay fixture') as ReplayFixture;
  const body = {
    schema: READ_GATE_POWER_SCHEMA,
    gate: replay.config,
    folds: replay.folds,
    simulation: SIMULATION,
    planned: PLANNED,
    effectsPp: EFFECTS_PP,
  };
  mkdirSync(dirname(FIXTURE), { recursive: true });
  writeFileSync(FIXTURE, `${JSON.stringify(body, null, 2)}\n`, 'utf8');
  process.stdout.write(`[read-gate-power] derived ${FIXTURE} from the R480 fold fixture\n`);
}

function inputFromFixture(): ReadGatePowerInput {
  const text = readText(FIXTURE, 'fixture');
  const parsed = parseJson(text, 'fixture') as Omit<ReadGatePowerInput, 'source'>;
  const source = { path: FIXTURE_REL, sha256: createSha(text) };
  return { ...parsed, source };
}

function createSha(text: string): string {
  return createHash('sha256').update(text).digest('hex');
}

function verifyFoldHashes(input: ReadGatePowerInput): void {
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
    const record = stored as ReadGatePowerRecord;
    if (record.schema !== READ_GATE_POWER_SCHEMA) {
      fail(`'${recordFile}' is not a ${READ_GATE_POWER_SCHEMA} record`);
    }
    try {
      checkReadGatePower(record, input);
    } catch (error) {
      fail((error as Error).message);
    }
    process.stdout.write(`[read-gate-power] ${name}: the power audit recomputes to itself\n`);
    return;
  }

  let record: ReadGatePowerRecord;
  try {
    record = buildReadGatePower(input);
  } catch (error) {
    fail((error as Error).message);
  }
  for (const line of readGatePowerLines(record)) process.stdout.write(`${line}\n`);
  if (argv.includes('--write')) {
    mkdirSync(dirname(recordFile), { recursive: true });
    writeFileSync(recordFile, `${JSON.stringify(record, null, 2)}\n`, 'utf8');
    process.stdout.write(`[read-gate-power] wrote ${recordFile}\n`);
  }
}

await main();
