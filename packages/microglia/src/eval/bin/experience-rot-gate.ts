/**
 * Experience-rot gate command: one committed fixture in, one recomputable record out.
 * Pure experience-rot arithmetic and a deterministic interface-drift replay over synthetic
 * episodes — no model call, no embedding, no dispatch.
 *
 *   pnpm eval:experience-rot-gate -- --record poc-experience-rot-gate-r353 --write
 *   pnpm eval:experience-rot-gate -- --check --record poc-experience-rot-gate-r353
 *
 * `--check` rebuilds the record from the fixture's own bytes and refuses one whose verdict drifted.
 */
import { readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  EXPERIENCE_ROT_GATE_SCHEMA,
  buildExperienceRotGate,
  checkExperienceRotGate,
  experienceRotGateLines,
  sha256Hex,
  type ExperienceRotInput,
  type ExperienceRotRecord,
} from '../experience-rot-gate.js';

const HERE = dirname(fileURLToPath(import.meta.url));
const RESULT_DIR =
  process.env['POC_EXPERIENCE_ROT_RESULT_DIR'] ??
  process.env['POC_RESULT_DIR'] ??
  join(HERE, '../../../../../eval/results');
const FIXTURE =
  process.env['POC_EXPERIENCE_ROT_FIXTURE'] ??
  join(HERE, '../../../../../eval/fixtures/experience-rot-gate.json');
const RECORD_NAME = 'poc-experience-rot-gate';

function fail(message: string): never {
  process.stderr.write(`[experience-rot-gate] ${message}\n`);
  process.exit(1);
}

function inputFromFixture(): ExperienceRotInput {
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
  const input = parsed as ExperienceRotInput;
  if (input.schema !== EXPERIENCE_ROT_GATE_SCHEMA) {
    fail(
      `fixture schema mismatch: expected ${EXPERIENCE_ROT_GATE_SCHEMA}, got ${String(input.schema)}`,
    );
  }
  return {
    ...input,
    source: {
      path: 'eval/fixtures/experience-rot-gate.json',
      sha256: sha256Hex(Buffer.from(text, 'utf8')),
    },
  };
}

async function main(): Promise<void> {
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
    let record: ExperienceRotRecord;
    try {
      record = JSON.parse(text) as ExperienceRotRecord;
    } catch {
      fail(`record ${recordName} is not JSON`);
    }
    checkExperienceRotGate(record, input);
    for (const line of experienceRotGateLines(record)) process.stdout.write(`${line}\n`);
    process.stdout.write('byte-for-byte recompute: ok\n');
    return;
  }

  const record = buildExperienceRotGate(input);
  if (has('--write')) {
    mkdirSync(RESULT_DIR, { recursive: true });
    writeFileSync(
      join(RESULT_DIR, `${recordName}.json`),
      `${JSON.stringify(record, null, 2)}\n`,
      'utf8',
    );
  }
  for (const line of experienceRotGateLines(record)) process.stdout.write(`${line}\n`);
  if (has('--write')) process.stdout.write(`wrote ${recordName}.json\n`);
}

main().catch((error: unknown) => fail(String(error)));
