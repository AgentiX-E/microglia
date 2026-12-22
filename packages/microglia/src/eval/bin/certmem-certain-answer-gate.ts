/**
 * CertMem certain-answer gate command: one committed fixture in, one recomputable
 * record out. Dataset composition, main-table averages, token cost per correct
 * answer, token-ratio bounds, size sweep, outcome split, ablation semantics,
 * build-cost ledger, perturbation gradient, judge validation, error attribution,
 * relabel sensitivity, order claim and a deterministic 12-scenario partial-order
 * replay — no model call, no embedding, no network.
 *
 *   pnpm eval:certmem-certain-answer-gate -- --record poc-certmem-certain-answer-gate-r371 --write
 *   pnpm eval:certmem-certain-answer-gate -- --check --record poc-certmem-certain-answer-gate-r371
 *
 * `--check` rebuilds the record from the fixture's own bytes and refuses one whose verdict drifted.
 */
import { readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  CCA_GATE_SCHEMA,
  buildCertMemGate,
  checkCertMemGate,
  ccaSha256Hex,
  certMemGateLines,
  type CcaInput,
  type CcaRecord,
} from '../certmem-certain-answer-gate.js';

const HERE = dirname(fileURLToPath(import.meta.url));
const RESULT_DIR =
  process.env['POC_CERTMEM_RESULT_DIR'] ??
  process.env['POC_RESULT_DIR'] ??
  join(HERE, '../../../../../eval/results');
const FIXTURE =
  process.env['POC_CERTMEM_FIXTURE'] ??
  join(HERE, '../../../../../eval/fixtures/certmem-certain-answer-gate.json');
const RECORD_NAME = 'poc-certmem-certain-answer-gate-r371';

function fail(message: string): never {
  process.stderr.write(`[certmem-certain-answer-gate] ${message}\n`);
  process.exit(1);
}

function inputFromFixture(): CcaInput {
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
  const input = parsed as CcaInput;
  if (input.schema !== CCA_GATE_SCHEMA) {
    fail(`fixture schema mismatch: expected ${CCA_GATE_SCHEMA}, got ${String(input.schema)}`);
  }
  return {
    ...input,
    source: {
      path: 'eval/fixtures/certmem-certain-answer-gate.json',
      sha256: ccaSha256Hex(text),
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
    let record: CcaRecord;
    try {
      record = JSON.parse(text) as CcaRecord;
    } catch {
      fail(`record ${recordName} is not JSON`);
    }
    checkCertMemGate(record, input);
    for (const line of certMemGateLines(record)) process.stdout.write(`${line}\n`);
    process.stdout.write('byte-for-byte recompute: ok\n');
    return;
  }

  const record = buildCertMemGate(input);
  if (has('--write')) {
    mkdirSync(RESULT_DIR, { recursive: true });
    writeFileSync(
      join(RESULT_DIR, `${recordName}.json`),
      `${JSON.stringify(record, null, 2)}\n`,
      'utf8',
    );
  }
  for (const line of certMemGateLines(record)) process.stdout.write(`${line}\n`);
  if (has('--write')) process.stdout.write(`wrote ${recordName}.json\n`);
}

try {
  main();
} catch (error) {
  fail(error instanceof Error ? error.message : String(error));
}
