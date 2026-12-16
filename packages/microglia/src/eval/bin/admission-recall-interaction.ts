/**
 * 2x2 admission x recall interaction audit command: one committed fixture in, one recomputable
 * record out. Every number is arithmetic over the fixture — no model call, no embedding, no
 * benchmark run. The paper numbers live in the fixture as reference only and never decide a verdict.
 *
 *   pnpm eval:admission-recall-interaction -- --record poc-admission-recall-interaction-r332 --write
 *   pnpm eval:admission-recall-interaction -- --check --record poc-admission-recall-interaction-r332
 *
 * `--check` rebuilds the record from the fixture's own bytes and refuses one whose main effects,
 * interaction contrast, composite mask or residual-harm verdict has drifted, so the write/use
 * interaction narrative cannot silently disagree with the projection it cites.
 */
import { readFileSync } from 'node:fs';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import {
  ADMISSION_RECALL_INTERACTION_SCHEMA,
  buildAdmissionRecallInteraction,
  checkAdmissionRecallInteraction,
  fixtureSha256,
  admissionRecallInteractionLines,
  type AdmissionRecallInteractionInput,
  type AdmissionRecallInteractionRecord,
} from '../admission-recall-interaction.js';
import { repoRoot } from './lib.js';

const RESULT_DIR =
  process.env['POC_ADMISSION_RECALL_RESULT_DIR'] ?? process.env['POC_RESULT_DIR'] ?? repoRoot('eval/results');
const FIXTURE = process.env['POC_ADMISSION_RECALL_FIXTURE'] ?? repoRoot('eval/fixtures/admission-recall-interaction.json');
const RECORD_NAME = 'poc-admission-recall-interaction';

function fail(message: string): never {
  process.stderr.write(`[admission-recall-interaction] ${message}\n`);
  process.exit(1);
}

function inputFromFixture(): AdmissionRecallInteractionInput {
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
  const input = parsed as AdmissionRecallInteractionInput;
  // The source hash is derived from the actual bytes, never trusted from the fixture body.
  return {
    ...input,
    source: { path: 'eval/fixtures/admission-recall-interaction.json', sha256: fixtureSha256(Buffer.from(text, 'utf8')) },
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
    const record = stored as AdmissionRecallInteractionRecord;
    if (record['schema'] !== ADMISSION_RECALL_INTERACTION_SCHEMA) {
      fail(`'${recordFile}' is not a ${ADMISSION_RECALL_INTERACTION_SCHEMA} record`);
    }
    try {
      checkAdmissionRecallInteraction(record, input);
    } catch (error) {
      fail((error as Error).message);
    }
    process.stdout.write(`[admission-recall-interaction] ${name}: the replication recomputes to itself\n`);
    return;
  }

  let record: AdmissionRecallInteractionRecord;
  try {
    record = buildAdmissionRecallInteraction(input);
  } catch (error) {
    fail((error as Error).message);
  }
  for (const line of admissionRecallInteractionLines(record)) process.stdout.write(`${line}\n`);
  if (argv.includes('--write')) {
    mkdirSync(dirname(recordFile), { recursive: true });
    writeFileSync(recordFile, `${JSON.stringify(record, null, 2)}\n`, 'utf8');
    process.stdout.write(`[admission-recall-interaction] wrote ${recordFile}\n`);
  }
}

await main();
