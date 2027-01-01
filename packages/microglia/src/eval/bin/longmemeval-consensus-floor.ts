/**
 * R509 readback: the fourteen committed 500-task LongMemEval-S records and the R502 ledger in, one
 * zero-call arm-family oracle ledger out.
 *
 *   pnpm eval:longmemeval-consensus-floor -- --derive
 *   pnpm eval:longmemeval-consensus-floor -- --write
 *   pnpm eval:longmemeval-consensus-floor -- --check --record poc-longmemeval-consensus-floor-r509
 *
 * `--derive` records the per-task correctness vector over the committed family together with the
 * ledger class and reason; `--write` and `--check` rebuild the ledger from the fixture and compare
 * bytes. Zero calls, CNY 0.
 */
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import {
  LME_CONSENSUS_FIXTURE_REL,
  LME_CONSENSUS_SCHEMA,
  buildConsensusFloorRecord,
  checkConsensusFloor,
  consensusFloorLines,
  deriveConsensusFloor,
  replayConsensusFloor,
  type ConsensusArmInput,
  type ConsensusFixture,
  type ConsensusRecord,
} from '../longmemeval-consensus-floor.js';
import { repoRoot } from './lib.js';

const RESULT_DIR = process.env['POC_RESULT_DIR'] ?? repoRoot('eval/results');
const FIXTURE = process.env['POC_CONSENSUS_FIXTURE'] ?? repoRoot(LME_CONSENSUS_FIXTURE_REL);
const RECORD_NAME = 'poc-longmemeval-consensus-floor-r509';
const RESIDUAL_LEDGER = 'eval/fixtures/longmemeval-residual-ledger.json';

/** Every committed 500-task LongMemEval-S record, one model and one judge, in ledger order. */
const ARMS: readonly { readonly id: string; readonly arm: string; readonly record: string }[] = [
  { id: 'polarity-validity-r410', arm: 'cortex-notes-window-stem-time-polarity-validity', record: 'eval/results/poc-memory-lane-full-lme-polarity-validity-r410.json' },
  { id: 'r384', arm: 'cortex-notes-session-stem-time-hybrid', record: 'eval/results/poc-memory-lane-full-lme-r384.json' },
  { id: 'window-budget32k-r496', arm: 'cortex-notes-window-stem-time-budget32k', record: 'eval/results/poc-memory-lane-full-lme-window-budget32k-r496.json' },
  { id: 'window-budget32k-r500', arm: 'cortex-notes-window-stem-time-budget32k', record: 'eval/results/poc-memory-lane-full-lme-window-budget32k-r500.json' },
  { id: 'window-budget48k-r500', arm: 'cortex-notes-window-stem-time-budget48k', record: 'eval/results/poc-memory-lane-full-lme-window-budget48k-r500.json' },
  { id: 'window-hybrid-pre32-polarity-r407', arm: 'cortex-notes-window-stem-time-hybrid-pre32-polarity', record: 'eval/results/poc-memory-lane-full-lme-window-hybrid-pre32-polarity-r407.json' },
  { id: 'window-hybrid-pre32-r394', arm: 'cortex-notes-window-stem-time-hybrid-pre32', record: 'eval/results/poc-memory-lane-full-lme-window-hybrid-pre32-r394.json' },
  { id: 'window-polarity-r395', arm: 'cortex-notes-window-stem-time-polarity', record: 'eval/results/poc-memory-lane-full-lme-window-polarity-r395.json' },
  { id: 'window-polarity-r486', arm: 'cortex-notes-window-stem-time-polarity', record: 'eval/results/poc-memory-lane-full-lme-window-polarity-r486.json' },
  { id: 'window-polarity-tail-r397', arm: 'cortex-notes-window-stem-time-polarity-tail', record: 'eval/results/poc-memory-lane-full-lme-window-polarity-tail-r397.json' },
  { id: 'window-r391', arm: 'cortex-notes-window-stem-time', record: 'eval/results/poc-memory-lane-full-lme-window-r391.json' },
  { id: 'window-r486', arm: 'cortex-notes-window-stem-time', record: 'eval/results/poc-memory-lane-full-lme-window-r486.json' },
  { id: 'window-r496', arm: 'cortex-notes-window-stem-time', record: 'eval/results/poc-memory-lane-full-lme-window-r496.json' },
  { id: 'window-rehearsal-r503', arm: 'cortex-notes-window-stem-time-budget48k-rehearsal', record: 'eval/results/poc-memory-lane-full-lme-window-rehearsal-r503.json' },
];

function fail(message: string): never {
  process.stderr.write(`[longmemeval-consensus-floor] ${message}\n`);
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

function derive(): void {
  const ledgerText = readText(repoRoot(RESIDUAL_LEDGER), 'residual ledger fixture');
  const inputs: ConsensusArmInput[] = ARMS.map((arm) => {
    const text = readText(repoRoot(arm.record), 'arm record');
    return { ...arm, sha256: sha256(text), parsed: parseJson(text, 'arm record') };
  });
  let fixture: ConsensusFixture;
  try {
    fixture = deriveConsensusFloor(inputs, parseJson(ledgerText, 'residual ledger fixture'), {
      ledger: RESIDUAL_LEDGER,
      ledgerSha256: sha256(ledgerText),
    });
  } catch (error) {
    fail((error as Error).message);
  }
  mkdirSync(dirname(FIXTURE), { recursive: true });
  writeFileSync(FIXTURE, `${JSON.stringify(fixture, null, 2)}\n`, 'utf8');
  process.stdout.write(
    `[longmemeval-consensus-floor] derived ${FIXTURE} with ${String(fixture.tasks)} rows\n`,
  );
}

function readFixture(): ConsensusFixture {
  const text = readText(FIXTURE, 'consensus floor fixture');
  try {
    return checkConsensusFloor(parseJson(text, 'consensus floor fixture'));
  } catch (error) {
    fail((error as Error).message);
  }
}

function main(): void {
  const argv = process.argv.slice(2);
  if (argv.includes('--derive')) {
    derive();
    return;
  }
  const name = flagOf(argv, '--record') || RECORD_NAME;
  const recordPath = join(RESULT_DIR, `${name}.json`);
  const fixture = readFixture();
  if (argv.includes('--check')) {
    const stored = parseJson(readText(recordPath, 'record'), 'record') as ConsensusRecord;
    if (stored.schema !== LME_CONSENSUS_SCHEMA) {
      fail(`'${recordPath}' is not a ${LME_CONSENSUS_SCHEMA} record`);
    }
    let rebuilt: ConsensusRecord;
    try {
      rebuilt = replayConsensusFloor(stored, fixture);
    } catch (error) {
      fail((error as Error).message);
    }
    if (JSON.stringify(stored) !== JSON.stringify(rebuilt)) fail(`record ${name} drifted from its replay`);
    for (const line of consensusFloorLines(stored)) process.stdout.write(`${line}\n`);
    process.stdout.write('byte-for-byte replay: ok\n');
    return;
  }
  let record: ConsensusRecord;
  try {
    record = buildConsensusFloorRecord(fixture);
  } catch (error) {
    fail((error as Error).message);
  }
  for (const line of consensusFloorLines(record)) process.stdout.write(`${line}\n`);
  if (argv.includes('--write')) {
    mkdirSync(dirname(recordPath), { recursive: true });
    writeFileSync(recordPath, `${JSON.stringify(record, null, 2)}\n`, 'utf8');
    process.stdout.write(`[longmemeval-consensus-floor] wrote ${recordPath}\n`);
  }
}

main();
