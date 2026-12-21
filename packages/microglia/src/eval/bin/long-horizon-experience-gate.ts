/**
 * Long-horizon experience gate command: one committed fixture in, one recomputable
 * record out. DejaVuBench suite composition, comparison flags, pass-variance explosion,
 * efficiency and harm counts, ICL inflation, file-store API collapse, lesson gaps,
 * marathon feedback comparison, seed-case ranges, extractor ablation, audit constants,
 * token ratios and a deterministic 12-episode memory-reuse replay — no model call,
 * no embedding, no network.
 *
 *   pnpm eval:long-horizon-experience-gate -- --record poc-long-horizon-experience-gate-r369 --write
 *   pnpm eval:long-horizon-experience-gate -- --check --record poc-long-horizon-experience-gate-r369
 *
 * `--check` rebuilds the record from the fixture's own bytes and refuses one whose verdict drifted.
 */
import { readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  LHE_GATE_SCHEMA,
  buildLongHorizonExperienceGate,
  checkLongHorizonExperienceGate,
  lheSha256Hex,
  longHorizonExperienceGateLines,
  type LheInput,
  type LheRecord,
} from '../long-horizon-experience-gate.js';

const HERE = dirname(fileURLToPath(import.meta.url));
const RESULT_DIR =
  process.env['POC_LONG_HORIZON_RESULT_DIR'] ??
  process.env['POC_RESULT_DIR'] ??
  join(HERE, '../../../../../eval/results');
const FIXTURE =
  process.env['POC_LONG_HORIZON_FIXTURE'] ??
  join(HERE, '../../../../../eval/fixtures/long-horizon-experience-gate.json');
const RECORD_NAME = 'poc-long-horizon-experience-gate-r369';

function fail(message: string): never {
  process.stderr.write(`[long-horizon-experience-gate] ${message}\n`);
  process.exit(1);
}

function inputFromFixture(): LheInput {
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
  const input = parsed as LheInput;
  if (input.schema !== LHE_GATE_SCHEMA) {
    fail(`fixture schema mismatch: expected ${LHE_GATE_SCHEMA}, got ${String(input.schema)}`);
  }
  return {
    ...input,
    source: {
      path: 'eval/fixtures/long-horizon-experience-gate.json',
      sha256: lheSha256Hex(Buffer.from(text, 'utf8')),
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
    let record: LheRecord;
    try {
      record = JSON.parse(text) as LheRecord;
    } catch {
      fail(`record ${recordName} is not JSON`);
    }
    checkLongHorizonExperienceGate(record, input);
    for (const line of longHorizonExperienceGateLines(record)) process.stdout.write(`${line}\n`);
    process.stdout.write('byte-for-byte recompute: ok\n');
    return;
  }

  const record = buildLongHorizonExperienceGate(input);
  if (has('--write')) {
    mkdirSync(RESULT_DIR, { recursive: true });
    writeFileSync(
      join(RESULT_DIR, `${recordName}.json`),
      `${JSON.stringify(record, null, 2)}\n`,
      'utf8',
    );
  }
  for (const line of longHorizonExperienceGateLines(record)) process.stdout.write(`${line}\n`);
  if (has('--write')) process.stdout.write(`wrote ${recordName}.json\n`);
}

try {
  main();
} catch (error) {
  fail(error instanceof Error ? error.message : String(error));
}
