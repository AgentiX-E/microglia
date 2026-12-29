/**
 * Write-form lattice command: the six committed folds' attributed items plus the recovered metadata
 * in, one recomputable lattice record out.
 *
 *   pnpm eval:write-form-lattice -- --derive
 *   pnpm eval:write-form-lattice -- --record poc-write-form-lattice-r483 --write
 *   pnpm eval:write-form-lattice -- --check --record poc-write-form-lattice-r483
 *
 * `--derive` joins the R482 fold fixture (items with episodes, kept, broke) with the R480 feature
 * fixture (kind, field, status) into this module's own item list; an id with no feature row is
 * emitted with all three attributes null rather than a guessed value. `--check` rebuilds the record
 * from the fixture bytes, refuses a drifted record, and re-hashes every fold record the fixture names
 * so a changed fold cannot pass silently.
 */
import { createHash } from 'node:crypto';
import { readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import {
  WRITE_FORM_LATTICE_SCHEMA,
  buildWriteFormLattice,
  checkWriteFormLattice,
  writeFormLatticeLines,
  type WriteFormInput,
  type WriteFormItem,
  type WriteFormRecord,
} from '../write-form-lattice.js';
import type { ReplayFold, ReplayItem } from '../read-gate-replay.js';
import { repoRoot } from './lib.js';

const RESULT_DIR = process.env['POC_WRITEFORM_RESULT_DIR'] ?? process.env['POC_RESULT_DIR'] ?? repoRoot('eval/results');
const FIXTURE = process.env['POC_WRITEFORM_FIXTURE'] ?? repoRoot('eval/fixtures/write-form-lattice.json');
const FIXTURE_REL = 'eval/fixtures/write-form-lattice.json';
const POOL_FIXTURE = repoRoot('eval/fixtures/read-gate-pool.json');
const RECORD_NAME = 'poc-write-form-lattice-r483';

const CONFIG = { minCoverage: 0.5, replications: 2000, seed: 483 } as const;

type PoolFixture = {
  readonly folds: readonly ReplayFold[];
  readonly features: readonly { readonly id: string; readonly kind: string; readonly field: string; readonly status: string }[];
};

function fail(message: string): never {
  process.stderr.write(`[write-form-lattice] ${message}\n`);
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

function attributesOf(
  id: string,
  features: ReadonlyMap<string, { readonly kind: string; readonly field: string; readonly status: string }>,
): Pick<WriteFormItem, 'kind' | 'field' | 'status'> {
  const row = features.get(id);
  if (row === undefined) return { kind: null, field: null, status: null };
  return { kind: row.kind, field: row.field === 'none' ? 'absent' : 'present', status: row.status };
}

function deriveFixture(): void {
  const pool = parseJson(readText(POOL_FIXTURE, 'pool fixture'), 'pool fixture') as PoolFixture;
  const features = new Map(pool.features.map((row) => [row.id, row] as const));
  const byId = new Map<string, { episodes: number; kept: number; broke: number }>();
  let pairs = 0;
  for (const fold of pool.folds) {
    pairs += fold.paired;
    for (const item of fold.items as readonly ReplayItem[]) {
      const current = byId.get(item.id) ?? { episodes: 0, kept: 0, broke: 0 };
      current.episodes += item.episodes;
      current.kept += item.kept;
      current.broke += item.broke;
      byId.set(item.id, current);
    }
  }
  const items = [...byId.entries()]
    .map(([id, counts]) => ({ id, ...counts, ...attributesOf(id, features) }))
    .sort((left, right) => (left.id < right.id ? -1 : 1));
  const body = { schema: WRITE_FORM_LATTICE_SCHEMA, config: CONFIG, pairs, items };
  mkdirSync(dirname(FIXTURE), { recursive: true });
  writeFileSync(FIXTURE, `${JSON.stringify(body, null, 2)}\n`, 'utf8');
  process.stdout.write(`[write-form-lattice] derived ${FIXTURE} from the R482 fold fixture and the R480 feature fixture\n`);
}

function createSha(text: string): string {
  return createHash('sha256').update(text).digest('hex');
}

function inputFromFixture(): WriteFormInput {
  const text = readText(FIXTURE, 'fixture');
  const parsed = parseJson(text, 'fixture') as Omit<WriteFormInput, 'source'>;
  const source = { path: FIXTURE_REL, sha256: createSha(text) };
  return { ...parsed, source };
}

function verifyFoldHashes(): void {
  const pool = parseJson(readText(POOL_FIXTURE, 'pool fixture'), 'pool fixture') as PoolFixture;
  for (const fold of pool.folds) {
    const path = join(repoRoot('.'), fold.record);
    let text: string;
    try {
      text = readFileSync(path, 'utf8');
    } catch {
      fail(`fold record ${fold.record} named by the pool fixture is missing`);
    }
    if (createSha(text) !== fold.recordSha256) {
      fail(`fold record ${fold.record} changed since the pool fixture was derived; re-derive it`);
    }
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
  verifyFoldHashes();

  if (argv.includes('--check')) {
    let stored: unknown;
    try {
      stored = JSON.parse(readFileSync(recordFile, 'utf8'));
    } catch {
      fail(`no record at ${recordFile}. A check with nothing to check is not a pass: write it first.`);
    }
    const record = stored as WriteFormRecord;
    if (record.schema !== WRITE_FORM_LATTICE_SCHEMA) {
      fail(`'${recordFile}' is not a ${WRITE_FORM_LATTICE_SCHEMA} record`);
    }
    try {
      checkWriteFormLattice(record, input);
    } catch (error) {
      fail((error as Error).message);
    }
    process.stdout.write(`[write-form-lattice] ${name}: the lattice recomputes to itself\n`);
    return;
  }

  let record: WriteFormRecord;
  try {
    record = buildWriteFormLattice(input);
  } catch (error) {
    fail((error as Error).message);
  }
  for (const line of writeFormLatticeLines(record)) process.stdout.write(`${line}\n`);
  if (argv.includes('--write')) {
    mkdirSync(dirname(recordFile), { recursive: true });
    writeFileSync(recordFile, `${JSON.stringify(record, null, 2)}\n`, 'utf8');
    process.stdout.write(`[write-form-lattice] wrote ${recordFile}\n`);
  }
}

await main();
