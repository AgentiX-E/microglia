/**
 * Prefix/batch/off-peak schedule command: one committed fixture in, one recomputable record out.
 * Every figure is arithmetic over the fixture's rate card and workload — no model call, no embedding,
 * no network run. The published 90/50/50 discounts live in the fixture as reference only.
 *
 *   pnpm eval:prefix-batch-schedule -- --record poc-prefix-batch-schedule-r335 --write
 *   pnpm eval:prefix-batch-schedule -- --check --record poc-prefix-batch-schedule-r335
 *
 * `--check` rebuilds the record from the fixture's own bytes and refuses one whose prefix-cache,
 * schedule-cap, saving-band or monotonicity verdict has drifted.
 */
import { readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import {
  PREFIX_BATCH_SCHEDULE_SCHEMA,
  buildPrefixBatchSchedule,
  checkPrefixBatchSchedule,
  sha256Hex,
  prefixBatchScheduleLines,
  type PrefixBatchScheduleInput,
  type PrefixBatchScheduleRecord,
} from '../prefix-batch-schedule.js';
import { repoRoot } from './lib.js';

const RESULT_DIR =
  process.env['POC_SCHEDULE_RESULT_DIR'] ?? process.env['POC_RESULT_DIR'] ?? repoRoot('eval/results');
const FIXTURE = process.env['POC_SCHEDULE_FIXTURE'] ?? repoRoot('eval/fixtures/prefix-batch-schedule.json');
const RECORD_NAME = 'poc-prefix-batch-schedule';

function fail(message: string): never {
  process.stderr.write(`[prefix-batch-schedule] ${message}\n`);
  process.exit(1);
}

function inputFromFixture(): PrefixBatchScheduleInput {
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
  const input = parsed as PrefixBatchScheduleInput;
  return {
    ...input,
    source: { path: 'eval/fixtures/prefix-batch-schedule.json', sha256: sha256Hex(Buffer.from(text, 'utf8')) },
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
    const record = stored as PrefixBatchScheduleRecord;
    if (record['schema'] !== PREFIX_BATCH_SCHEDULE_SCHEMA) {
      fail(`'${recordFile}' is not a ${PREFIX_BATCH_SCHEDULE_SCHEMA} record`);
    }
    try {
      checkPrefixBatchSchedule(record, input);
    } catch (error) {
      fail((error as Error).message);
    }
    process.stdout.write(`[prefix-batch-schedule] ${name}: the replication recomputes to itself\n`);
    return;
  }

  let record: PrefixBatchScheduleRecord;
  try {
    record = buildPrefixBatchSchedule(input);
  } catch (error) {
    fail((error as Error).message);
  }
  for (const line of prefixBatchScheduleLines(record)) process.stdout.write(`${line}\n`);
  if (argv.includes('--write')) {
    mkdirSync(dirname(recordFile), { recursive: true });
    writeFileSync(recordFile, `${JSON.stringify(record, null, 2)}\n`, 'utf8');
    process.stdout.write(`[prefix-batch-schedule] wrote ${recordFile}\n`);
  }
}

await main();
