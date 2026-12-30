/**
 * LongMemEval preflight command: the six committed LongMemEval-S arm records, the cortex-gain pairs
 * and the knowledge-update stratum in, one recomputable record of what the family can and cannot
 * claim out.
 *
 *   pnpm eval:longmemeval-preflight -- --derive
 *   pnpm eval:longmemeval-preflight -- --record poc-longmemeval-preflight-r485 --write
 *   pnpm eval:longmemeval-preflight -- --check --record poc-longmemeval-preflight-r485
 *
 * `--derive` reads per-task correctness from the six records, the six recorded pairs from the
 * cortex-gain record and the 78 knowledge-update ids from the R393 gate fixture. `--check` rebuilds
 * the record from the fixture bytes, refuses a drifted record, and re-hashes every arm record the
 * fixture names so a changed record cannot pass silently.
 */
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import {
  LME_PREFLIGHT_SCHEMA,
  buildLmePreflight,
  checkLmePreflight,
  lmePreflightLines,
  type LmeArm,
  type LmePreflightInput,
  type LmePreflightRecord,
  type LmeReferencePair,
} from '../longmemeval-preflight.js';
import { repoRoot } from './lib.js';

const RESULT_DIR = process.env['POC_PREFLIGHT_RESULT_DIR'] ?? process.env['POC_RESULT_DIR'] ?? repoRoot('eval/results');
const FIXTURE = process.env['POC_PREFLIGHT_FIXTURE'] ?? repoRoot('eval/fixtures/longmemeval-preflight.json');
const FIXTURE_REL = 'eval/fixtures/longmemeval-preflight.json';
const GAIN_RECORD = repoRoot('eval/results/history/cortex-gain-r428.json');
const STRATUM_FIXTURE = repoRoot('eval/fixtures/memory-time-polarity-gate.json');
const RECORD_NAME = 'poc-longmemeval-preflight-r485';

const CONFIG = {
  alpha: 0.05,
  replications: 4000,
  seed: 485,
  minimumPower: 0.8,
  ceilingHeadroom: 0.1,
} as const;

/** The six arms, in the order R391-R410 committed them. */
const ARM_RECORDS = [
  { id: 'r391', file: 'poc-memory-lane-full-lme-window-r391.json' },
  { id: 'r394', file: 'poc-memory-lane-full-lme-window-hybrid-pre32-r394.json' },
  { id: 'r395', file: 'poc-memory-lane-full-lme-window-polarity-r395.json' },
  { id: 'r397', file: 'poc-memory-lane-full-lme-window-polarity-tail-r397.json' },
  { id: 'r407', file: 'poc-memory-lane-full-lme-window-hybrid-pre32-polarity-r407.json' },
  { id: 'r410', file: 'poc-memory-lane-full-lme-polarity-validity-r410.json' },
] as const;

const STRATUM_NAME = 'knowledge-update';

type LaneRecord = {
  readonly arm: string;
  readonly totals: { readonly tasks: number; readonly correct: number; readonly cny: number; readonly calls: number };
  readonly items: readonly { readonly id: string; readonly correct: boolean }[];
};

type GainRecord = {
  readonly pairs: readonly {
    readonly from: string;
    readonly to: string;
    readonly paired: number;
    readonly gains: number;
    readonly losses: number;
    readonly delta_pp: number;
    readonly exact_mcnemar_p: number;
  }[];
};

type StratumFixture = { readonly rows: readonly { readonly id: string }[] };

function fail(message: string): never {
  process.stderr.write(`[longmemeval-preflight] ${message}\n`);
  process.exit(1);
}

function readText(path: string, name: string): string {
  try {
    return readFileSync(path, 'utf8');
  } catch {
    fail(`cannot read ${name} ${path}`);
  }
}

function parseJson(text: string, name: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    fail(`${name} is not JSON`);
  }
}

function sha256(text: string): string {
  return createHash('sha256').update(text).digest('hex');
}

function deriveFixture(): void {
  const gain = parseJson(readText(GAIN_RECORD, 'cortex-gain record'), 'cortex-gain record') as GainRecord;
  const stratum = parseJson(readText(STRATUM_FIXTURE, 'stratum fixture'), 'stratum fixture') as StratumFixture;

  const loaded = ARM_RECORDS.map((arm) => {
    const text = readText(join(repoRoot('.'), 'eval/results', arm.file), `arm record ${arm.file}`);
    const record = parseJson(text, `arm record ${arm.file}`) as LaneRecord;
    return { arm, text, record };
  });

  const ids = loaded[0]?.record.items.map((item) => item.id) ?? [];
  if (ids.length === 0) fail('the first arm record carries no items');

  const arms: LmeArm[] = loaded.map(({ arm, text, record }) => {
    const byId = new Map(record.items.map((item) => [item.id, item.correct] as const));
    const outcomes = ids.map((id) => {
      const correct = byId.get(id);
      if (correct === undefined) fail(`arm ${arm.id} does not score task ${id}`);
      return correct ? '1' : '0';
    });
    return {
      id: arm.id,
      arm: record.arm,
      record: `eval/results/${arm.file}`,
      sha256: sha256(text),
      total: record.totals.tasks,
      correct: record.totals.correct,
      cny: record.totals.cny,
      calls: record.totals.calls,
      outcomes: outcomes.join(''),
    };
  });

  const reference: LmeReferencePair[] = gain.pairs.map((pair) => ({
    from: pair.from,
    to: pair.to,
    paired: pair.paired,
    gains: pair.gains,
    losses: pair.losses,
    deltaPp: pair.delta_pp,
    exactMcNemarP: pair.exact_mcnemar_p,
  }));

  const body = {
    schema: LME_PREFLIGHT_SCHEMA,
    config: CONFIG,
    tasks: ids,
    arms,
    reference,
    stratum: { name: STRATUM_NAME, ids: stratum.rows.map((row) => row.id) },
  };
  mkdirSync(dirname(FIXTURE), { recursive: true });
  writeFileSync(FIXTURE, `${JSON.stringify(body, null, 2)}\n`, 'utf8');
  process.stdout.write(`[longmemeval-preflight] derived ${FIXTURE} from six arm records\n`);
}

function inputFromFixture(): LmePreflightInput {
  const text = readText(FIXTURE, 'fixture');
  const parsed = parseJson(text, 'fixture') as Omit<LmePreflightInput, 'source'>;
  return { ...parsed, source: { path: FIXTURE_REL, sha256: sha256(text) } };
}

function verifyRecordHashes(input: LmePreflightInput): void {
  for (const arm of input.arms) {
    const path = join(repoRoot('.'), arm.record);
    let text: string;
    try {
      text = readFileSync(path, 'utf8');
    } catch {
      fail(`arm record ${arm.record} named by the fixture is missing`);
    }
    if (sha256(text) !== arm.sha256) fail(`arm record ${arm.record} changed since the fixture was derived; re-derive it`);
  }
}

async function main(): Promise<void> {
  const argv = process.argv.slice(2);
  const flag = (name: string): string => {
    const index = argv.indexOf(name);
    return index === -1 ? '' : (argv[index + 1] ?? '');
  };
  if (argv.includes('--derive')) {
    deriveFixture();
    return;
  }
  const name = flag('--record') || RECORD_NAME;
  const recordFile = join(RESULT_DIR, `${name}.json`);
  const input = inputFromFixture();
  verifyRecordHashes(input);

  if (argv.includes('--check')) {
    let stored: unknown;
    try {
      stored = JSON.parse(readFileSync(recordFile, 'utf8'));
    } catch {
      fail(`no record at ${recordFile}. A check with nothing to check is not a pass: write it first.`);
    }
    const record = stored as LmePreflightRecord;
    if (record.schema !== LME_PREFLIGHT_SCHEMA) {
      fail(`'${recordFile}' is not a ${LME_PREFLIGHT_SCHEMA} record`);
    }
    try {
      checkLmePreflight(record, input);
    } catch (error) {
      fail((error as Error).message);
    }
    process.stdout.write(`[longmemeval-preflight] ${name}: the family recomputes to itself\n`);
    return;
  }

  let record: LmePreflightRecord;
  try {
    record = buildLmePreflight(input);
  } catch (error) {
    fail((error as Error).message);
  }
  for (const line of lmePreflightLines(record)) process.stdout.write(`${line}\n`);
  if (argv.includes('--write')) {
    mkdirSync(dirname(recordFile), { recursive: true });
    writeFileSync(recordFile, `${JSON.stringify(record, null, 2)}\n`, 'utf8');
    process.stdout.write(`[longmemeval-preflight] wrote ${recordFile}\n`);
  }
}

await main();
