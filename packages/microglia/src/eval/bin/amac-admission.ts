/**
 * A-MAC five-factor admission replication command: one committed fixture in, one recomputable
 * record out. Every number is arithmetic over the fixture — no model call, no embedding, no
 * benchmark run. The single Utility "LLM call" of the paper is an injected scalar in the fixture.
 *
 *   pnpm eval:amac-admission -- --record poc-amac-admission-r330 --write
 *   pnpm eval:amac-admission -- --check --record poc-amac-admission-r330
 *
 * `--check` rebuilds the record from the fixture's own bytes and refuses one whose scores,
 * ablations, conflict merge or dominance verdict have drifted, so the write-side admission
 * narrative cannot silently disagree with the projection it cites.
 */
import { readFileSync } from 'node:fs';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import {
  AMAC_ADMISSION_SCHEMA,
  amacAdmissionLines,
  buildAmacAdmission,
  checkAmacAdmission,
  fixtureSha256,
  type AmacAdmissionInput,
  type AmacAdmissionRecord,
} from '../amac-admission.js';
import { repoRoot } from './lib.js';

const RESULT_DIR =
  process.env['POC_AMAC_ADMISSION_RESULT_DIR'] ?? process.env['POC_RESULT_DIR'] ?? repoRoot('eval/results');
const FIXTURE = process.env['POC_AMAC_ADMISSION_FIXTURE'] ?? repoRoot('eval/fixtures/amac-admission.json');
const RECORD_NAME = 'poc-amac-admission';

function fail(message: string): never {
  process.stderr.write(`[amac-admission] ${message}\n`);
  process.exit(1);
}

function inputFromFixture(): AmacAdmissionInput {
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
  const input = parsed as AmacAdmissionInput;
  // The source hash is derived from the actual bytes, never trusted from the fixture body.
  return {
    ...input,
    source: { path: 'eval/fixtures/amac-admission.json', sha256: fixtureSha256(Buffer.from(text, 'utf8')) },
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
  const input = inputFromFixture();

  if (argv.includes('--check')) {
    let stored: unknown;
    try {
      stored = JSON.parse(readFileSync(recordFile, 'utf8'));
    } catch {
      fail(`no record at ${recordFile}. A check with nothing to check is not a pass: write it first.`);
    }
    const record = stored as AmacAdmissionRecord;
    if (record['schema'] !== AMAC_ADMISSION_SCHEMA) {
      fail(`'${recordFile}' is not a ${AMAC_ADMISSION_SCHEMA} record`);
    }
    try {
      checkAmacAdmission(record, input);
    } catch (error) {
      fail((error as Error).message);
    }
    process.stdout.write(`[amac-admission] ${name}: the replication recomputes to itself\n`);
    return;
  }

  let record: AmacAdmissionRecord;
  try {
    record = buildAmacAdmission(input);
  } catch (error) {
    fail((error as Error).message);
  }
  for (const line of amacAdmissionLines(record)) process.stdout.write(`${line}\n`);
  if (argv.includes('--write')) {
    mkdirSync(dirname(recordFile), { recursive: true });
    writeFileSync(recordFile, `${JSON.stringify(record, null, 2)}\n`, 'utf8');
    process.stdout.write(`[amac-admission] wrote ${recordFile}\n`);
  }
}

await main();
