/**
 * R510 readback: the R509 family fixture in, one candidate-incremental-ceiling ledger out.
 *
 *   pnpm eval:longmemeval-floor-overlap -- --write
 *   pnpm eval:longmemeval-floor-overlap -- --check --record poc-longmemeval-floor-overlap-r510
 *
 * The R502 candidates' target predicates are re-applied to the committed R509 fixture, so there is
 * no derivation step of its own: `--write` and `--check` rebuild the record from the committed
 * fixture and compare bytes. Zero calls, CNY 0.
 */
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import {
  checkConsensusFloor,
  LME_CONSENSUS_CLAIMED,
  type ConsensusFixture,
} from '../longmemeval-consensus-floor.js';
import {
  LME_OVERLAP_CONSENSUS_FIXTURE_REL,
  LME_OVERLAP_CONSENSUS_RECORD,
  LME_OVERLAP_SCHEMA,
  buildFloorOverlapRecord,
  floorOverlapLines,
  replayFloorOverlap,
  type FloorOverlapRecord,
} from '../longmemeval-floor-overlap.js';
import { repoRoot } from './lib.js';

const RESULT_DIR = process.env['POC_RESULT_DIR'] ?? repoRoot('eval/results');
const RECORD_NAME = 'poc-longmemeval-floor-overlap-r510';

function fail(message: string): never {
  process.stderr.write(`[longmemeval-floor-overlap] ${message}\n`);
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

function main(): void {
  const argv = process.argv.slice(2);
  const name = flagOf(argv, '--record') || RECORD_NAME;
  const recordPath = join(RESULT_DIR, `${name}.json`);
  const fixtureText = readText(repoRoot(LME_OVERLAP_CONSENSUS_FIXTURE_REL), 'consensus floor fixture');
  const recordText = readText(repoRoot(LME_OVERLAP_CONSENSUS_RECORD), 'consensus floor record');
  let consensus: ConsensusFixture;
  try {
    consensus = checkConsensusFloor(parseJson(fixtureText, 'consensus floor fixture'));
  } catch (error) {
    fail((error as Error).message);
  }
  const source = {
    consensusFixture: LME_OVERLAP_CONSENSUS_FIXTURE_REL,
    consensusFixtureSha256: sha256(fixtureText),
    consensusRecord: LME_OVERLAP_CONSENSUS_RECORD,
    consensusRecordSha256: sha256(recordText),
  };
  if (argv.includes('--check')) {
    const stored = parseJson(readText(recordPath, 'record'), 'record') as FloorOverlapRecord;
    if (stored.schema !== LME_OVERLAP_SCHEMA) {
      fail(`'${recordPath}' is not a ${LME_OVERLAP_SCHEMA} record`);
    }
    let rebuilt: FloorOverlapRecord;
    try {
      rebuilt = replayFloorOverlap(stored, consensus, LME_CONSENSUS_CLAIMED);
    } catch (error) {
      fail((error as Error).message);
    }
    if (JSON.stringify(stored) !== JSON.stringify(rebuilt)) fail(`record ${name} drifted from its replay`);
    if (stored.source.consensusFixtureSha256 !== source.consensusFixtureSha256) {
      fail('record was derived from a different consensus fixture hash');
    }
    if (stored.source.consensusRecordSha256 !== source.consensusRecordSha256) {
      fail('record was derived from a different consensus record hash');
    }
    for (const line of floorOverlapLines(stored)) process.stdout.write(`${line}\n`);
    process.stdout.write('byte-for-byte replay: ok\n');
    return;
  }
  let record: FloorOverlapRecord;
  try {
    record = buildFloorOverlapRecord(consensus, source, LME_CONSENSUS_CLAIMED);
  } catch (error) {
    fail((error as Error).message);
  }
  for (const line of floorOverlapLines(record)) process.stdout.write(`${line}\n`);
  if (argv.includes('--write')) {
    mkdirSync(dirname(recordPath), { recursive: true });
    writeFileSync(recordPath, `${JSON.stringify(record, null, 2)}\n`, 'utf8');
    process.stdout.write(`[longmemeval-floor-overlap] wrote ${recordPath}\n`);
  }
}

main();
