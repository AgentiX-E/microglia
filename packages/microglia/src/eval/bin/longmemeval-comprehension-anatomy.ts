/**
 * R515 readback command: the two committed 48k records, the R493 locus fixture and the released
 * LongMemEval-S fixture in, one zero-call comprehension-anatomy ledger out.
 *
 *   pnpm eval:longmemeval-comprehension-anatomy -- --derive --full-fixture /path/to/full.json
 *   pnpm eval:longmemeval-comprehension-anatomy -- --write
 *   pnpm eval:longmemeval-comprehension-anatomy -- --check --record poc-longmemeval-comprehension-anatomy-r515
 *
 * `--derive` measures each comprehension miss's pack shape, gold placement, answer writability,
 * reply class and replicate stability, and stores only those counts and booleans. `--write` and
 * `--check` rebuild the record from that fixture and compare bytes. Zero model calls, zero
 * embedder calls.
 */
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import {
  LME_COMPREHENSION_ANATOMY_FIXTURE_REL,
  LME_COMPREHENSION_ANATOMY_SCHEMA,
  buildComprehensionAnatomyRecord,
  checkComprehensionAnatomyRecord,
  comprehensionAnatomyLines,
  deriveComprehensionAnatomyFixture,
  validateComprehensionAnatomyFixture,
  type ComprehensionAnatomyFixture,
  type ComprehensionAnatomyRecord,
} from '../longmemeval-comprehension-anatomy.js';
import { LME_READ_ADMISSION_FIXTURE_SHA256 } from '../longmemeval-read-admission.js';
import { repoRoot } from './lib.js';

const RESULT_DIR =
  process.env['POC_ANATOMY_RESULT_DIR'] ?? process.env['POC_RESULT_DIR'] ?? repoRoot('eval/results');
const FIXTURE =
  process.env['POC_ANATOMY_FIXTURE'] ?? repoRoot(LME_COMPREHENSION_ANATOMY_FIXTURE_REL);
const RECORD_NAME = 'poc-longmemeval-comprehension-anatomy-r515';
const LOCUS_REL = 'eval/fixtures/longmemeval-fact-locus.json';
const TREATMENT_REL = 'eval/results/poc-memory-lane-full-lme-window-budget48k-r500.json';
const REPLICATE_REL = 'eval/results/poc-memory-lane-full-lme-window-budget48k-r512.json';

function fail(message: string): never {
  process.stderr.write(`[longmemeval-comprehension-anatomy] ${message}\n`);
  process.exit(1);
}

function readText(path: string, label: string): string {
  try {
    return readFileSync(path, 'utf8');
  } catch {
    fail(`cannot read ${label} ${path}`);
  }
}

function parseJson(text: string, label: string): unknown {
  try {
    return JSON.parse(text) as unknown;
  } catch {
    fail(`${label} is not JSON`);
  }
}

function sha256(text: string): string {
  return createHash('sha256').update(text, 'utf8').digest('hex');
}

function flagOf(argv: readonly string[], name: string): string {
  const index = argv.indexOf(name);
  return index === -1 ? '' : (argv[index + 1] ?? '');
}

function deriveFixture(fullPath: string): void {
  const fullText = readText(fullPath, 'full LongMemEval-S fixture');
  if (sha256(fullText) !== LME_READ_ADMISSION_FIXTURE_SHA256) {
    fail('the full fixture sha256 is not the released LongMemEval-S fixture this round was registered against');
  }
  const locusText = readText(repoRoot(LOCUS_REL), 'locus fixture');
  const treatmentText = readText(repoRoot(TREATMENT_REL), 'R500 48k record');
  const replicateText = readText(repoRoot(REPLICATE_REL), 'R512 48k replicate record');
  let fixture: ComprehensionAnatomyFixture;
  try {
    fixture = deriveComprehensionAnatomyFixture(
      parseJson(treatmentText, 'R500 48k record'),
      parseJson(replicateText, 'R512 48k replicate record'),
      parseJson(locusText, 'locus fixture'),
      parseJson(fullText, 'full fixture'),
      {
        releaseSha256: LME_READ_ADMISSION_FIXTURE_SHA256,
        locusPath: LOCUS_REL,
        locusSha256: sha256(locusText),
        treatmentPath: TREATMENT_REL,
        treatmentSha256: sha256(treatmentText),
        replicatePath: REPLICATE_REL,
        replicateSha256: sha256(replicateText),
      },
    );
  } catch (error) {
    fail((error as Error).message);
  }
  mkdirSync(dirname(FIXTURE), { recursive: true });
  writeFileSync(FIXTURE, `${JSON.stringify(fixture, null, 2)}\n`, 'utf8');
  process.stdout.write(
    `[longmemeval-comprehension-anatomy] derived ${FIXTURE}: ${fixture.population.comprehension} comprehension misses of ${fixture.population.misses} misses\n`,
  );
}

function main(): void {
  const argv = process.argv.slice(2);
  if (argv.includes('--derive')) {
    const fullPath = flagOf(argv, '--full-fixture') || process.env['POC_LME_FULL_FIXTURE'] || '';
    if (fullPath === '') fail('--derive needs --full-fixture (or POC_LME_FULL_FIXTURE)');
    deriveFixture(fullPath);
    return;
  }
  const name = flagOf(argv, '--record') || RECORD_NAME;
  const recordPath = join(RESULT_DIR, `${name}.json`);
  const fixtureText = readText(FIXTURE, 'anatomy fixture');
  let fixture: ComprehensionAnatomyFixture;
  try {
    fixture = validateComprehensionAnatomyFixture(parseJson(fixtureText, 'anatomy fixture'));
  } catch (error) {
    fail((error as Error).message);
  }
  const source = { path: LME_COMPREHENSION_ANATOMY_FIXTURE_REL, sha256: sha256(fixtureText) };
  if (argv.includes('--check')) {
    const stored = parseJson(readText(recordPath, 'record'), 'record') as ComprehensionAnatomyRecord;
    if (stored.schema !== LME_COMPREHENSION_ANATOMY_SCHEMA) {
      fail(`'${recordPath}' is not a ${LME_COMPREHENSION_ANATOMY_SCHEMA} record`);
    }
    try {
      checkComprehensionAnatomyRecord(stored, fixture, source);
    } catch (error) {
      fail((error as Error).message);
    }
    for (const line of comprehensionAnatomyLines(stored)) process.stdout.write(`${line}\n`);
    process.stdout.write('byte-for-byte replay: ok\n');
    return;
  }
  let record: ComprehensionAnatomyRecord;
  try {
    record = buildComprehensionAnatomyRecord(fixture, source);
  } catch (error) {
    fail((error as Error).message);
  }
  for (const line of comprehensionAnatomyLines(record)) process.stdout.write(`${line}\n`);
  if (argv.includes('--write')) {
    mkdirSync(dirname(recordPath), { recursive: true });
    writeFileSync(recordPath, `${JSON.stringify(record, null, 2)}\n`, 'utf8');
    process.stdout.write(`[longmemeval-comprehension-anatomy] wrote ${recordPath}\n`);
  }
}

main();
