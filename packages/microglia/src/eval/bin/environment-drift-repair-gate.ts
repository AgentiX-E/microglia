/**
 * Environment-drift repair gate command: one committed fixture in, one recomputable
 * record out. WebArena-Drift site splits, drift-operator mix, main-table counts,
 * staleness and utility gains, repair occurrence/application/lift, maintenance
 * strategy trade-offs, ablation variants, exact McNemar tests, bootstrap MU shift,
 * baseline reproduction, conflict fire gradient, judge and tracer validation, USD
 * cost ratios and a deterministic 12-episode repair replay — no model call, no
 * embedding, no network.
 *
 *   pnpm eval:environment-drift-repair-gate -- --record poc-environment-drift-repair-gate-r370 --write
 *   pnpm eval:environment-drift-repair-gate -- --check --record poc-environment-drift-repair-gate-r370
 *
 * `--check` rebuilds the record from the fixture's own bytes and refuses one whose verdict drifted.
 */
import { readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  EDR_GATE_SCHEMA,
  buildEnvironmentDriftRepairGate,
  checkEnvironmentDriftRepairGate,
  edrSha256Hex,
  environmentDriftRepairGateLines,
  type EdrInput,
  type EdrRecord,
} from '../environment-drift-repair-gate.js';

const HERE = dirname(fileURLToPath(import.meta.url));
const RESULT_DIR =
  process.env['POC_ENV_DRIFT_RESULT_DIR'] ??
  process.env['POC_RESULT_DIR'] ??
  join(HERE, '../../../../../eval/results');
const FIXTURE =
  process.env['POC_ENV_DRIFT_FIXTURE'] ??
  join(HERE, '../../../../../eval/fixtures/environment-drift-repair-gate.json');
const RECORD_NAME = 'poc-environment-drift-repair-gate-r370';

function fail(message: string): never {
  process.stderr.write(`[environment-drift-repair-gate] ${message}\n`);
  process.exit(1);
}

function inputFromFixture(): EdrInput {
  let text: string;
  try {
    text = readFileSync(FIXTURE, 'utf8');
  } catch {
    fail(`cannot read fixture ${FIXTURE}`);
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    fail(`fixture ${FIXTURE} is not JSON`);
  }
  const input = parsed as EdrInput;
  if (input.schema !== EDR_GATE_SCHEMA) {
    fail(`fixture schema mismatch: expected ${EDR_GATE_SCHEMA}, got ${String(input.schema)}`);
  }
  return {
    ...input,
    source: {
      path: 'eval/fixtures/environment-drift-repair-gate.json',
      sha256: edrSha256Hex(text),
    },
  };
}

function main(): void {
  const argv = process.argv.slice(2);
  const flag = (name: string): string => {
    const index = argv.indexOf(name);
    return index >= 0 && index + 1 < argv.length ? argv[index + 1]! : '';
  };
  const has = (name: string): boolean => argv.includes(name);
  const recordName = flag('--record') || RECORD_NAME;
  const input = inputFromFixture();

  if (has('--check')) {
    let text: string;
    try {
      text = readFileSync(join(RESULT_DIR, `${recordName}.json`), 'utf8');
    } catch {
      fail(`cannot read record ${recordName}`);
    }
    let record: EdrRecord;
    try {
      record = JSON.parse(text) as EdrRecord;
    } catch {
      fail(`record ${recordName} is not JSON`);
    }
    checkEnvironmentDriftRepairGate(record, input);
    for (const line of environmentDriftRepairGateLines(record)) process.stdout.write(`${line}\n`);
    process.stdout.write('byte-for-byte recompute: ok\n');
    return;
  }

  const record = buildEnvironmentDriftRepairGate(input);
  if (has('--write')) {
    mkdirSync(RESULT_DIR, { recursive: true });
    writeFileSync(
      join(RESULT_DIR, `${recordName}.json`),
      `${JSON.stringify(record, null, 2)}\n`,
      'utf8',
    );
  }
  for (const line of environmentDriftRepairGateLines(record)) process.stdout.write(`${line}\n`);
  if (has('--write')) process.stdout.write(`wrote ${recordName}.json\n`);
}

try {
  main();
} catch (error) {
  fail(error instanceof Error ? error.message : String(error));
}
