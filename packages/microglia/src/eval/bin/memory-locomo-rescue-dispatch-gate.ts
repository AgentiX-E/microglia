/**
 * LoCoMo staged rescue-dispatch gate command: committed fixtures in, recomputable record out.
 *
 *   pnpm eval:memory-locomo-rescue-dispatch-gate -- --derive
 *   pnpm eval:memory-locomo-rescue-dispatch-gate -- --record poc-memory-locomo-rescue-dispatch-gate-r413 --write
 *   pnpm eval:memory-locomo-rescue-dispatch-gate -- --check --record poc-memory-locomo-rescue-dispatch-gate-r413
 *
 * `--derive` joins the R399 premise fixture, R401 premise-check fixture, R404 rescue fixture and
 * R412 rescue-product fixture over all 1,986 official rows, binding every upstream fixture and
 * record digest. `--check` recomputes the record from the fixture bytes.
 */
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  RESCUE_DISPATCH_CONFIG,
  RESCUE_DISPATCH_METRIC,
  RESCUE_DISPATCH_SCHEMA,
  buildRescueDispatchGate,
  checkRescueDispatchGate,
  rescueDispatchLines,
  type MemoryRescueDispatchRecord,
  type RescueDispatchCategory,
  type RescueDispatchInput,
  type RescueDispatchRow,
  type RescueDispatchSource,
} from '../memory-locomo-rescue-dispatch-gate.js';
import type { PremiseRescueLabel, PremiseRescueOutcome } from '../../memory/premise-rescue.js';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, '../../../../..');
const RESULT_DIR =
  process.env['POC_RESCUE_DISPATCH_RESULT_DIR'] ?? process.env['POC_RESULT_DIR'] ?? join(ROOT, 'eval/results');
const FIXTURE =
  process.env['POC_RESCUE_DISPATCH_FIXTURE'] ??
  join(ROOT, 'eval/fixtures/memory-locomo-rescue-dispatch-gate.json');
const FIXTURE_REL = 'eval/fixtures/memory-locomo-rescue-dispatch-gate.json';
const RECORD_NAME = 'poc-memory-locomo-rescue-dispatch-gate-r413';

const PREMISE_FIXTURE_REL = 'eval/fixtures/memory-locomo-premise-gate.json';
const PREMISE_RECORD_REL = 'eval/results/poc-memory-locomo-premise-gate-r399.json';
const CHECK_FIXTURE_REL = 'eval/fixtures/memory-locomo-premise-check-gate.json';
const CHECK_RECORD_REL = 'eval/results/poc-memory-locomo-premise-check-r401.json';
const RESCUE_FIXTURE_REL = 'eval/fixtures/memory-locomo-premise-rescue-gate.json';
const RESCUE_RECORD_REL = 'eval/results/poc-memory-locomo-premise-rescue-gate-r404.json';
const PRODUCT_FIXTURE_REL = 'eval/fixtures/memory-locomo-rescue-product-gate.json';
const PRODUCT_RECORD_REL = 'eval/results/poc-memory-locomo-rescue-product-gate-r412.json';

const REFERENCE = [
  'Base correctness and citation presence: the committed R412 rescue-product fixture over the R392 full-split LoCoMo window record (1,986 official questions).',
  'Attribution flags: the committed R399 premise fixture (namedSpeaker and subjectMismatch per row).',
  'Check and rescue labels: the committed R401 premise-check fixture (667 rows) and R404 premise-rescue fixture (575 rows).',
  'SOTA reference: the published 0.9470 LoCoMo figure is registered as an external comparison point, not re-measured here.',
];

const NOTES = [
  'The gate joins four committed fixtures and runs the product-side staged decision (memory/premise-rescue) with no model, embedding or network call.',
  'Final correctness is a counterfactual over the recorded R392 replies and matches the R412 registered outcome row for row.',
];

function fail(message: string): never {
  process.stderr.write(`[memory-rescue-dispatch] ${message}\n`);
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

function isOutcome(value: unknown): value is PremiseRescueOutcome {
  return value === 'outside' || value === 'released' || value === 'abstained';
}

function derive(): void {
  const premiseText = readText(join(ROOT, PREMISE_FIXTURE_REL), 'R399 premise fixture');
  const premiseRecordText = readText(join(ROOT, PREMISE_RECORD_REL), 'R399 premise record');
  const checkText = readText(join(ROOT, CHECK_FIXTURE_REL), 'R401 premise-check fixture');
  const checkRecordText = readText(join(ROOT, CHECK_RECORD_REL), 'R401 premise-check record');
  const rescueText = readText(join(ROOT, RESCUE_FIXTURE_REL), 'R404 rescue fixture');
  const rescueRecordText = readText(join(ROOT, RESCUE_RECORD_REL), 'R404 rescue record');
  const productText = readText(join(ROOT, PRODUCT_FIXTURE_REL), 'R412 rescue-product fixture');
  const productRecordText = readText(join(ROOT, PRODUCT_RECORD_REL), 'R412 rescue-product record');

  const flaggedById = new Map<string, boolean>();
  for (const raw of rowsOf(premiseText, 'R399 premise fixture')) {
    if (
      typeof raw['id'] !== 'string' ||
      typeof raw['category'] !== 'number' ||
      typeof raw['adversarial'] !== 'boolean' ||
      typeof raw['correct'] !== 'boolean' ||
      typeof raw['namedSpeaker'] !== 'boolean' ||
      typeof raw['subjectMismatch'] !== 'boolean'
    ) {
      fail('R399 premise row must carry id, category, adversarial, correct, namedSpeaker and subjectMismatch');
    }
    flaggedById.set(raw['id'], raw['namedSpeaker'] && raw['subjectMismatch']);
  }

  const checkById = new Map<string, PremiseRescueLabel>();
  for (const raw of rowsOf(checkText, 'R401 premise-check fixture')) {
    if (typeof raw['id'] !== 'string' || !isLabel(raw['label'])) {
      fail('R401 premise-check row must carry id and label');
    }
    checkById.set(raw['id'], raw['label']);
  }

  const rescueById = new Map<string, PremiseRescueLabel>();
  for (const raw of rowsOf(rescueText, 'R404 rescue fixture')) {
    if (typeof raw['id'] !== 'string' || !isLabel(raw['label'])) {
      fail('R404 rescue row must carry id and label');
    }
    rescueById.set(raw['id'], raw['label']);
  }

  const rows: RescueDispatchRow[] = [];
  for (const raw of rowsOf(productText, 'R412 rescue-product fixture')) {
    if (
      typeof raw['id'] !== 'string' ||
      typeof raw['category'] !== 'number' ||
      typeof raw['adversarial'] !== 'boolean' ||
      typeof raw['baseCorrect'] !== 'boolean' ||
      typeof raw['citationMissing'] !== 'boolean' ||
      !isOutcome(raw['rescue'])
    ) {
      fail('R412 rescue-product row must carry id, category, adversarial, baseCorrect, citationMissing and rescue');
    }
    const id = raw['id'];
    const flagged = flaggedById.get(id);
    if (flagged === undefined) fail(`R399 premise fixture has no row for ${id}`);
    const expectedOutcome = raw['rescue'];
    rows.push({
      id,
      category: raw['category'] as RescueDispatchCategory,
      adversarial: raw['adversarial'],
      baseCorrect: raw['baseCorrect'],
      citationMissing: raw['citationMissing'],
      flagged,
      checkLabel: checkById.get(id) ?? null,
      rescueLabel: rescueById.get(id) ?? null,
      expectedOutcome,
    });
  }

  const sources: RescueDispatchSource[] = [
    {
      record: PREMISE_RECORD_REL,
      recordSha256: sha256Hex(premiseRecordText),
      fixture: PREMISE_FIXTURE_REL,
      fixtureSha256: sha256Hex(premiseText),
      derivedBy: 'pnpm eval:memory-locomo-rescue-dispatch-gate -- --derive',
    },
    {
      record: CHECK_RECORD_REL,
      recordSha256: sha256Hex(checkRecordText),
      fixture: CHECK_FIXTURE_REL,
      fixtureSha256: sha256Hex(checkText),
      derivedBy: 'pnpm eval:memory-locomo-rescue-dispatch-gate -- --derive',
    },
    {
      record: RESCUE_RECORD_REL,
      recordSha256: sha256Hex(rescueRecordText),
      fixture: RESCUE_FIXTURE_REL,
      fixtureSha256: sha256Hex(rescueText),
      derivedBy: 'pnpm eval:memory-locomo-rescue-dispatch-gate -- --derive',
    },
    {
      record: PRODUCT_RECORD_REL,
      recordSha256: sha256Hex(productRecordText),
      fixture: PRODUCT_FIXTURE_REL,
      fixtureSha256: sha256Hex(productText),
      derivedBy: 'pnpm eval:memory-locomo-rescue-dispatch-gate -- --derive',
    },
  ];
  const payload = { config: RESCUE_DISPATCH_CONFIG, sources, rows };
  const next = {
    schema: RESCUE_DISPATCH_SCHEMA,
    metric: RESCUE_DISPATCH_METRIC,
    source: { path: FIXTURE_REL, sha256: sha256Hex(JSON.stringify(payload)) },
    ...payload,
    reference: REFERENCE,
    notes: NOTES,
  };
  mkdirSync(dirname(FIXTURE), { recursive: true });
  writeFileSync(FIXTURE, `${JSON.stringify(next)}\n`, 'utf8');
  process.stdout.write(`wrote ${FIXTURE} (${String(rows.length)} rows)\n`);
}

function fixtureInput(text: string): RescueDispatchInput {
  const parsed = parseJson(text, `fixture ${FIXTURE}`) as Record<string, unknown>;
  if (parsed['schema'] !== RESCUE_DISPATCH_SCHEMA) {
    fail(`fixture schema mismatch: expected ${RESCUE_DISPATCH_SCHEMA}, got ${String(parsed['schema'])}`);
  }
  return {
    ...(parsed as unknown as Omit<RescueDispatchInput, 'source'>),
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
    const record = parseJson(text, `record ${recordName}`) as MemoryRescueDispatchRecord;
    checkRescueDispatchGate(record, input, sha256Hex(fixtureText));
    for (const line of rescueDispatchLines(record)) process.stdout.write(`${line}\n`);
    process.stdout.write('byte-for-byte recompute: ok\n');
    return;
  }
  const record = buildRescueDispatchGate(input, sha256Hex(fixtureText));
  if (has('--write')) {
    mkdirSync(RESULT_DIR, { recursive: true });
    writeFileSync(join(RESULT_DIR, `${recordName}.json`), `${JSON.stringify(record, null, 2)}\n`, 'utf8');
  }
  for (const line of rescueDispatchLines(record)) process.stdout.write(`${line}\n`);
  if (has('--write')) process.stdout.write(`wrote ${recordName}.json\n`);
}

main();
