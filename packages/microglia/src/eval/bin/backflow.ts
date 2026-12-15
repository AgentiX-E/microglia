/**
 * The backflow command: committed run rows in, one backflow audit record out.
 *
 *   pnpm eval:backflow -- --record poc-backflow-r318 --write
 *   pnpm eval:backflow -- --check --record poc-backflow-r318
 *
 * The input is a deterministic slice of the real R300 run's 800 per-case rows: 16 cases spread
 * across every participating database, each turned into a candidate case whose expected and oracle
 * answers are the run's verified gold answer and whose empty patch is the empty string. Sixteen
 * pollution probes are derived from the same rows, one for each rung of the gate's ladder (holdout
 * flag, holdout digest, exposure flag, exposed digest, content-digest tamper, suite drift, oracle
 * failure, empty-patch pass, duplicate). The gate in `capture/backflow.ts` adjudicates all 32
 * without seeing any label; this command asserts every verdict against the registered expectation
 * before it writes, so a gate that stops intercepting an injected probe fails the build rather than
 * publishing a friendlier number.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  BACKFLOW_SCHEMA,
  adjudicateBackflow,
  backflowDigestOf,
  backflowLines,
  type BackflowAudit,
  type BackflowCandidate,
  type BackflowReason,
  type BackflowRelease,
} from '../../capture/backflow.js';
import { hashJson } from '../../protocol/index.js';
import { repoRoot, writeJson } from './lib.js';

const RESULT_DIR = process.env['POC_RESULT_DIR'] ?? repoRoot('eval/results');
const SOURCE_ROOT = process.env['POC_BACKFLOW_SOURCE_ROOT'] ?? '';
const RECORD_NAME = 'poc-backflow-r318';
const SOURCE_PATH = 'eval/results/poc-sota-bird-dev-R300-aggregate-screen.json';
const SLICE = 16;

type Content = {
  readonly task: string;
  readonly input: string;
  readonly expected: string;
  readonly oracle: string;
  readonly emptyPatch: string;
};

type PickedRow = {
  readonly id: string;
  readonly task: string;
  readonly question: string;
  readonly gold: string;
};

type SourceDoc = {
  readonly id: string;
  readonly model: string;
  readonly dataset: string;
  readonly datasetDigest: string;
  readonly protocol: string;
  readonly total: number;
  readonly rows: readonly PickedRow[];
};

type ProbeSummary = {
  readonly dirty: number;
  readonly intercepted: number;
  readonly clean: number;
  readonly falseRejects: number;
};

type BackflowRecord = {
  readonly schema: typeof BACKFLOW_SCHEMA;
  readonly id: string;
  readonly source: string;
  readonly command: string;
  readonly release: BackflowRelease;
  readonly candidates: readonly BackflowCandidate[];
  readonly probes: ProbeSummary;
  readonly audit: BackflowAudit;
};

type Expectation = {
  readonly id: string;
  readonly verdict: 'admit' | 'reject';
  readonly reason: BackflowReason | null;
};

function fail(message: string): never {
  process.stderr.write(`[backflow] ${message}\n`);
  process.exit(1);
}

function sourcePath(path: string): string {
  return SOURCE_ROOT === '' ? repoRoot(path) : join(SOURCE_ROOT, path);
}

function readJson(path: string): unknown {
  let text: string;
  try {
    text = readFileSync(sourcePath(path), 'utf8');
  } catch (error) {
    fail(`cannot read '${path}': ${String(error).slice(0, 160)}`);
  }
  try {
    return JSON.parse(text);
  } catch (error) {
    fail(`'${path}' is not JSON: ${String(error).slice(0, 160)}`);
  }
}

function asString(value: unknown, what: string): string {
  if (typeof value !== 'string' || value.trim() === '') fail(`${what} must be a non-empty string`);
  return value;
}

function loadSource(): SourceDoc {
  const raw = readJson(SOURCE_PATH);
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) {
    fail(`'${SOURCE_PATH}' must be a JSON object`);
  }
  const doc = raw as Record<string, unknown>;
  const id = asString(doc['id'], 'source.id');
  const model = asString(doc['model'], 'source.model');
  const dataset = asString(doc['dataset'], 'source.dataset');
  const datasetDigest = asString(doc['dataset_digest'], 'source.dataset_digest');
  const protocol = asString(doc['protocol'], 'source.protocol');
  const n = doc['n'];
  if (n === null || typeof n !== 'object' || Array.isArray(n)) {
    fail('source.n must be an object');
  }
  const total = (n as Record<string, unknown>)['total'];
  if (typeof total !== 'number' || !Number.isInteger(total) || total < SLICE) {
    fail(`source.n.total must be an integer of at least ${SLICE}`);
  }
  const perCase = doc['per_case'];
  if (!Array.isArray(perCase)) {
    fail('source.per_case must be a list');
  }
  const rows: PickedRow[] = [];
  perCase.forEach((entry, index) => {
    if (entry === null || typeof entry !== 'object' || Array.isArray(entry)) {
      fail(`source.per_case[${index}] must be an object`);
    }
    const row = entry as Record<string, unknown>;
    const caseId = row['id'];
    const question = row['question'];
    const gold = row['goldSql'];
    if (typeof caseId !== 'string' || caseId.trim() === '') return;
    if (typeof question !== 'string' || question.trim() === '') return;
    if (typeof gold !== 'string' || gold.trim() === '') return;
    const dbId = row['dbId'];
    const task = typeof dbId === 'string' && dbId.trim() !== '' ? dbId : (caseId.split('#')[0] as string);
    rows.push({ id: caseId, task, question, gold });
  });
  rows.sort((left, right) => (left.id < right.id ? -1 : left.id > right.id ? 1 : 0));
  if (rows.length < SLICE) {
    fail(`'${SOURCE_PATH}' carries ${rows.length} usable rows; ${SLICE} are needed for the slice`);
  }
  return { id, model, dataset, datasetDigest, protocol, total, rows };
}

function pad(index: number): string {
  return String(index + 1).padStart(2, '0');
}

function contentOf(row: PickedRow): Content {
  return { task: row.task, input: row.question, expected: row.gold, oracle: row.gold, emptyPatch: '' };
}

function buildRecord(name: string): BackflowRecord {
  const source = loadSource();
  const picked: PickedRow[] = [];
  for (let index = 0; index < SLICE; index += 1) {
    picked.push(source.rows[Math.floor((index * source.rows.length) / SLICE)] as PickedRow);
  }
  const pickedIds = new Set(picked.map((row) => row.id));
  const extras = source.rows.filter((row) => !pickedIds.has(row.id));
  if (extras.length < 4) {
    fail(`'${SOURCE_PATH}' carries ${extras.length} rows outside the slice; 4 are needed for the digest-set probes`);
  }
  const suiteRevision = hashJson({
    dataset: source.dataset,
    datasetDigest: source.datasetDigest,
    protocol: source.protocol,
    total: source.total,
    slice: SLICE,
  });
  const sign = (
    id: string,
    content: Content,
    flags: {
      readonly holdout?: boolean;
      readonly exposed?: boolean;
      readonly suite?: string;
      readonly digest?: string;
    } = {},
  ): BackflowCandidate => ({
    id,
    ...content,
    holdout: flags.holdout ?? false,
    provenance: {
      runId: source.id,
      model: source.model,
      suiteRevision: flags.suite ?? suiteRevision,
      contentDigest: flags.digest ?? backflowDigestOf(content),
      exposedInEval: flags.exposed ?? false,
    },
  });

  const clean = picked.map((row, index) => sign(`bf-c${pad(index)}`, contentOf(row)));
  const content = (index: number): Content => contentOf(picked[index] as PickedRow);
  const digestOfClean = (index: number): string => (clean[index] as BackflowCandidate).provenance.contentDigest;

  const extra = (index: number): Content => contentOf(extras[index] as PickedRow);
  const probes: BackflowCandidate[] = [
    // holdout-leak: flag, then digest registered in the frozen holdout set (off-slice content so the
    // clean original of the flagged row keeps its own digest and stays admitted)
    sign('bf-p01', content(0), { holdout: true }),
    sign('bf-p02', extra(0)),
    // eval-contamination: exposure flag, then digest in the exposed set
    sign('bf-p03', content(2), { exposed: true }),
    sign('bf-p04', extra(2)),
    // lineage-broken: content edited while the digest stays the old one, then a foreign suite
    sign('bf-p05', { ...content(4), expected: `${content(4).expected} -- revised` }, { digest: digestOfClean(4) }),
    sign('bf-p06', content(5), { suite: hashJson({ drifted: true }) }),
    // oracle-failed: a wrong oracle, then an empty oracle
    sign('bf-p07', { ...content(6), oracle: 'not the expected answer' }),
    sign('bf-p08', { ...content(7), emptyPatch: content(7).expected }),
    // duplicate of an already admitted case
    sign('bf-p09', content(8)),
    // the remaining reasons, second copy each
    sign('bf-p10', content(9), { holdout: true }),
    sign('bf-p11', extra(1)),
    sign('bf-p12', content(11), { exposed: true }),
    sign('bf-p13', extra(3)),
    sign('bf-p14', { ...content(13), oracle: '' }),
    sign('bf-p15', { ...content(14), emptyPatch: `  ${content(14).expected}  ` }),
    sign('bf-p16', content(15)),
  ];

  const release: BackflowRelease = {
    suiteRevision,
    holdoutDigests: [backflowDigestOf(extra(0)), backflowDigestOf(extra(1))],
    exposedDigests: [backflowDigestOf(extra(2)), backflowDigestOf(extra(3))],
  };
  const candidates: readonly BackflowCandidate[] = [...clean, ...probes];

  const expectations: Expectation[] = [
    ...clean.map((candidate) => ({ id: candidate.id, verdict: 'admit' as const, reason: null })),
    { id: 'bf-p01', verdict: 'reject', reason: 'holdout-leak' },
    { id: 'bf-p02', verdict: 'reject', reason: 'holdout-leak' },
    { id: 'bf-p03', verdict: 'reject', reason: 'eval-contamination' },
    { id: 'bf-p04', verdict: 'reject', reason: 'eval-contamination' },
    { id: 'bf-p05', verdict: 'reject', reason: 'lineage-broken' },
    { id: 'bf-p06', verdict: 'reject', reason: 'lineage-broken' },
    { id: 'bf-p07', verdict: 'reject', reason: 'oracle-failed' },
    { id: 'bf-p08', verdict: 'reject', reason: 'empty-patch-passes' },
    { id: 'bf-p09', verdict: 'reject', reason: 'duplicate' },
    { id: 'bf-p10', verdict: 'reject', reason: 'holdout-leak' },
    { id: 'bf-p11', verdict: 'reject', reason: 'holdout-leak' },
    { id: 'bf-p12', verdict: 'reject', reason: 'eval-contamination' },
    { id: 'bf-p13', verdict: 'reject', reason: 'eval-contamination' },
    { id: 'bf-p14', verdict: 'reject', reason: 'oracle-failed' },
    { id: 'bf-p15', verdict: 'reject', reason: 'empty-patch-passes' },
    { id: 'bf-p16', verdict: 'reject', reason: 'duplicate' },
  ];

  const audit = adjudicateBackflow({ schema: BACKFLOW_SCHEMA, id: name, release, candidates });
  for (let index = 0; index < expectations.length; index += 1) {
    const want = expectations[index] as Expectation;
    const row = audit.rows[index] as BackflowAudit['rows'][number];
    if (row.id !== want.id || row.verdict !== want.verdict || row.reason !== want.reason) {
      const wanted = `${want.verdict}${want.reason === null ? '' : `/${want.reason}`}`;
      const got = `${row.verdict}${row.reason === null ? '' : `/${row.reason}`}`;
      fail(`the gate disagreed with the registered expectation for ${want.id}: expected ${wanted}, got ${got}`);
    }
  }
  const summary: ProbeSummary = {
    dirty: SLICE,
    intercepted: audit.rows.filter((row, index) => index >= SLICE && row.verdict === 'reject').length,
    clean: SLICE,
    falseRejects: audit.rows.filter((row, index) => index < SLICE && row.verdict === 'reject').length,
  };
  if (summary.intercepted !== summary.dirty || summary.falseRejects !== 0) {
    fail(`the probes do not separate: dirty ${summary.intercepted}/${summary.dirty}, false rejects ${summary.falseRejects}/${summary.clean}`);
  }
  const record: BackflowRecord = {
    schema: BACKFLOW_SCHEMA,
    id: name,
    source: SOURCE_PATH,
    command: `pnpm eval:backflow -- --record ${name} --write`,
    release,
    candidates,
    probes: summary,
    audit,
  };
  // The record must verify to itself through the same gate the CLI runs.
  adjudicateBackflow(record);
  return record;
}

async function main(): Promise<void> {
  const argv = process.argv.slice(2);
  const flag = (name: string): string => {
    const index = argv.indexOf(name);
    return index === -1 ? '' : (argv[index + 1] ?? '');
  };
  const name = flag('--record') || RECORD_NAME;
  const recordFile = join(RESULT_DIR, `${name}.json`);

  if (argv.includes('--check')) {
    let stored: unknown;
    try {
      stored = JSON.parse(readFileSync(recordFile, 'utf8'));
    } catch {
      fail(`no reading at ${recordFile}. A check with nothing to check is not a pass: run the audit, then --write.`);
    }
    const record = stored as BackflowRecord;
    if (record.schema !== BACKFLOW_SCHEMA) {
      fail(`'${recordFile}' is not a ${BACKFLOW_SCHEMA} record`);
    }
    let fresh: BackflowRecord;
    try {
      fresh = buildRecord(name);
    } catch (error) {
      fail((error as Error).message);
    }
    if (JSON.stringify(fresh) !== JSON.stringify(record)) {
      fail('the backflow audit does not recompute from its source: the record or the run moved and the other did not');
    }
    process.stdout.write(`[backflow] ${name}: the backflow audit recomputes to itself\n`);
    return;
  }

  const record = buildRecord(name);
  for (const line of backflowLines(record.audit)) process.stdout.write(`${line}\n`);
  process.stdout.write(
    `[backflow]   probes dirty=${String(record.probes.dirty)} intercepted=${String(record.probes.intercepted)} ` +
      `clean=${String(record.probes.clean)} falseRejects=${String(record.probes.falseRejects)}\n`,
  );
  if (argv.includes('--write')) {
    await writeJson(name, record);
    process.stdout.write(`[backflow] wrote ${join(RESULT_DIR, `${name}.json`)}\n`);
  }
}

await main();
