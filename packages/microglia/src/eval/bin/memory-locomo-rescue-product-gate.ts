/**
 * LoCoMo rescue-product gate command: committed fixtures in, recomputable record out.
 *
 *   pnpm eval:memory-locomo-rescue-product-gate -- --derive
 *   pnpm eval:memory-locomo-rescue-product-gate -- --record poc-memory-locomo-rescue-product-gate-r412 --write
 *   pnpm eval:memory-locomo-rescue-product-gate -- --check --record poc-memory-locomo-rescue-product-gate-r412
 *
 * `--derive` joins the committed R399 premise fixture, R406 citation fixture, R401 premise-check
 * fixture and R404 rescue fixture over all 1,986 official rows, applying the product-side release
 * policy and binding every upstream fixture and record digest. `--check` recomputes the record from
 * the fixture bytes.
 */
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  RESCUE_PRODUCT_CONFIG,
  RESCUE_PRODUCT_METRIC,
  RESCUE_PRODUCT_SCHEMA,
  buildRescueProductGate,
  checkRescueProductGate,
  rescueProductLines,
  type MemoryRescueProductRecord,
  type RescueOutcome,
  type RescueProductCategory,
  type RescueProductInput,
  type RescueProductRow,
  type RescueProductSource,
} from '../memory-locomo-rescue-product-gate.js';
import {
  premiseRescueReleasesAbstention,
  type PremiseRescueLabel,
} from '../../memory/premise-rescue.js';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, '../../../../..');
const RESULT_DIR =
  process.env['POC_RESCUE_PRODUCT_RESULT_DIR'] ?? process.env['POC_RESULT_DIR'] ?? join(ROOT, 'eval/results');
const FIXTURE =
  process.env['POC_RESCUE_PRODUCT_FIXTURE'] ??
  join(ROOT, 'eval/fixtures/memory-locomo-rescue-product-gate.json');
const FIXTURE_REL = 'eval/fixtures/memory-locomo-rescue-product-gate.json';
const RECORD_NAME = 'poc-memory-locomo-rescue-product-gate-r412';

const PREMISE_FIXTURE_REL = 'eval/fixtures/memory-locomo-premise-gate.json';
const PREMISE_RECORD_REL = 'eval/results/poc-memory-locomo-premise-gate-r399.json';
const CITATION_FIXTURE_REL = 'eval/fixtures/memory-locomo-citation-gate.json';
const CITATION_RECORD_REL = 'eval/results/poc-memory-locomo-citation-gate-r406.json';
const CHECK_FIXTURE_REL = 'eval/fixtures/memory-locomo-premise-check-gate.json';
const CHECK_RECORD_REL = 'eval/results/poc-memory-locomo-premise-check-r401.json';
const RESCUE_FIXTURE_REL = 'eval/fixtures/memory-locomo-premise-rescue-gate.json';
const RESCUE_RECORD_REL = 'eval/results/poc-memory-locomo-premise-rescue-gate-r404.json';

const REFERENCE = [
  'Base rows and correctness: the committed R399 premise-gate fixture over the R392 full-split LoCoMo window record (1,986 official questions).',
  'Citation presence: the committed R406 citation-gate fixture (missing official citations per row) over the same split.',
  'Parent flags and rescue labels: the committed R401 premise-check fixture (667 flagged rows) and R404 premise-rescue fixture (575 UNSUPPORTED rows); release decisions use the product-side memory/premise-rescue policy.',
  'SOTA reference: the published 0.9470 LoCoMo figure is registered as an external comparison point, not re-measured here.',
];

const NOTES = [
  'The gate joins four committed fixtures and applies the product-side release policy with no model, embedding or network call.',
  'Final correctness is a counterfactual over the recorded R392 replies: an abstained adversarial row scores one and an abstained answerable row scores zero, matching the R404 registered rule.',
];

function fail(message: string): never {
  process.stderr.write(`[memory-rescue-product] ${message}\n`);
  process.exit(1);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object';
}

function sha256Hex(text: string): string {
  return createHash('sha256').update(text, 'utf8').digest('hex');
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

function rowsOf(text: string, name: string): readonly Record<string, unknown>[] {
  const parsed = parseJson(text, name);
  if (!isRecord(parsed) || !Array.isArray(parsed['rows'])) fail(`${name} must carry rows`);
  return (parsed['rows'] as unknown[]).map((raw, index) => {
    if (!isRecord(raw)) fail(`${name} row ${String(index)} must be an object`);
    return raw;
  });
}

function isLabel(value: unknown): value is PremiseRescueLabel {
  return value === 'supported' || value === 'unsupported' || value === 'unparsed';
}

function derive(): void {
  const premiseText = readText(join(ROOT, PREMISE_FIXTURE_REL), 'R399 premise fixture');
  const premiseRecordText = readText(join(ROOT, PREMISE_RECORD_REL), 'R399 premise record');
  const citationText = readText(join(ROOT, CITATION_FIXTURE_REL), 'R406 citation fixture');
  const citationRecordText = readText(join(ROOT, CITATION_RECORD_REL), 'R406 citation record');
  const checkText = readText(join(ROOT, CHECK_FIXTURE_REL), 'R401 premise-check fixture');
  const checkRecordText = readText(join(ROOT, CHECK_RECORD_REL), 'R401 premise-check record');
  const rescueText = readText(join(ROOT, RESCUE_FIXTURE_REL), 'R404 rescue fixture');
  const rescueRecordText = readText(join(ROOT, RESCUE_RECORD_REL), 'R404 rescue record');

  const citationByMissing = new Map<string, boolean>();
  for (const raw of rowsOf(citationText, 'R406 citation fixture')) {
    if (typeof raw['id'] !== 'string' || typeof raw['missing'] !== 'number') {
      fail('R406 citation row must carry id and missing');
    }
    citationByMissing.set(raw['id'], raw['missing'] > 0);
  }

  const unsupported = new Set<string>();
  for (const raw of rowsOf(checkText, 'R401 premise-check fixture')) {
    if (typeof raw['id'] !== 'string' || !isLabel(raw['label'])) {
      fail('R401 premise-check row must carry id and label');
    }
    if (raw['label'] === 'unsupported') unsupported.add(raw['id']);
  }

  const rescueById = new Map<
    string,
    { readonly label: PremiseRescueLabel; readonly adversarial: boolean; readonly correctBefore: boolean }
  >();
  for (const raw of rowsOf(rescueText, 'R404 rescue fixture')) {
    if (
      typeof raw['id'] !== 'string' ||
      !isLabel(raw['label']) ||
      typeof raw['adversarial'] !== 'boolean' ||
      typeof raw['correctBefore'] !== 'boolean'
    ) {
      fail('R404 rescue row must carry id, label, adversarial and correctBefore');
    }
    rescueById.set(raw['id'], {
      label: raw['label'],
      adversarial: raw['adversarial'],
      correctBefore: raw['correctBefore'],
    });
  }
  if (rescueById.size !== unsupported.size || [...rescueById.keys()].some((id) => !unsupported.has(id))) {
    fail('R404 rescue rows must equal the R401 UNSUPPORTED firing set');
  }

  const rows: RescueProductRow[] = [];
  for (const raw of rowsOf(premiseText, 'R399 premise fixture')) {
    if (
      typeof raw['id'] !== 'string' ||
      typeof raw['category'] !== 'number' ||
      typeof raw['adversarial'] !== 'boolean' ||
      typeof raw['correct'] !== 'boolean'
    ) {
      fail('R399 premise row must carry id, category, adversarial and correct');
    }
    const id = raw['id'];
    const missing = citationByMissing.get(id);
    if (missing === undefined) fail(`R406 citation fixture has no row for ${id}`);
    const rescue = rescueById.get(id);
    let outcome: RescueOutcome = 'outside';
    if (rescue !== undefined) {
      if (rescue.adversarial !== raw['adversarial'] || rescue.correctBefore !== raw['correct']) {
        fail(`R404 rescue row ${id} disagrees with the R399 premise fixture`);
      }
      outcome = premiseRescueReleasesAbstention(rescue.label) ? 'released' : 'abstained';
    }
    rows.push({
      id,
      category: raw['category'] as RescueProductCategory,
      adversarial: raw['adversarial'],
      baseCorrect: raw['correct'],
      citationMissing: missing,
      rescue: outcome,
    });
  }

  const sources: RescueProductSource[] = [
    {
      record: PREMISE_RECORD_REL,
      recordSha256: sha256Hex(premiseRecordText),
      fixture: PREMISE_FIXTURE_REL,
      fixtureSha256: sha256Hex(premiseText),
      derivedBy: 'pnpm eval:memory-locomo-rescue-product-gate -- --derive',
    },
    {
      record: CITATION_RECORD_REL,
      recordSha256: sha256Hex(citationRecordText),
      fixture: CITATION_FIXTURE_REL,
      fixtureSha256: sha256Hex(citationText),
      derivedBy: 'pnpm eval:memory-locomo-rescue-product-gate -- --derive',
    },
    {
      record: CHECK_RECORD_REL,
      recordSha256: sha256Hex(checkRecordText),
      fixture: CHECK_FIXTURE_REL,
      fixtureSha256: sha256Hex(checkText),
      derivedBy: 'pnpm eval:memory-locomo-rescue-product-gate -- --derive',
    },
    {
      record: RESCUE_RECORD_REL,
      recordSha256: sha256Hex(rescueRecordText),
      fixture: RESCUE_FIXTURE_REL,
      fixtureSha256: sha256Hex(rescueText),
      derivedBy: 'pnpm eval:memory-locomo-rescue-product-gate -- --derive',
    },
  ];
  const payload = { config: RESCUE_PRODUCT_CONFIG, sources, rows };
  const next = {
    schema: RESCUE_PRODUCT_SCHEMA,
    metric: RESCUE_PRODUCT_METRIC,
    source: { path: FIXTURE_REL, sha256: sha256Hex(JSON.stringify(payload)) },
    ...payload,
    reference: REFERENCE,
    notes: NOTES,
  };
  mkdirSync(dirname(FIXTURE), { recursive: true });
  writeFileSync(FIXTURE, `${JSON.stringify(next)}\n`, 'utf8');
  process.stdout.write(`wrote ${FIXTURE} (${String(rows.length)} rows)\n`);
}

function fixtureInput(text: string): RescueProductInput {
  const parsed = parseJson(text, `fixture ${FIXTURE}`) as Record<string, unknown>;
  if (parsed['schema'] !== RESCUE_PRODUCT_SCHEMA) {
    fail(`fixture schema mismatch: expected ${RESCUE_PRODUCT_SCHEMA}, got ${String(parsed['schema'])}`);
  }
  return {
    ...(parsed as unknown as Omit<RescueProductInput, 'source'>),
    source: { path: FIXTURE_REL, sha256: sha256Hex(text) },
  };
}

function main(): void {
  const argv = process.argv.slice(2);
  const flag = (name: string): string => {
    const index = argv.indexOf(name);
    return index >= 0 && index + 1 < argv.length ? argv[index + 1]! : '';
  };
  const has = (name: string): boolean => argv.includes(name);
  if (has('--derive')) {
    derive();
    return;
  }
  const recordName = flag('--record') || RECORD_NAME;
  const fixtureText = readText(FIXTURE, 'fixture');
  const input = fixtureInput(fixtureText);
  if (has('--check')) {
    const text = readText(join(RESULT_DIR, `${recordName}.json`), 'record');
    const record = parseJson(text, `record ${recordName}`) as MemoryRescueProductRecord;
    checkRescueProductGate(record, input, sha256Hex(fixtureText));
    for (const line of rescueProductLines(record)) process.stdout.write(`${line}\n`);
    process.stdout.write('byte-for-byte recompute: ok\n');
    return;
  }
  const record = buildRescueProductGate(input, sha256Hex(fixtureText));
  if (has('--write')) {
    mkdirSync(RESULT_DIR, { recursive: true });
    writeFileSync(join(RESULT_DIR, `${recordName}.json`), `${JSON.stringify(record, null, 2)}\n`, 'utf8');
  }
  for (const line of rescueProductLines(record)) process.stdout.write(`${line}\n`);
  if (has('--write')) process.stdout.write(`wrote ${recordName}.json\n`);
}

main();
