/**
 * Evidence-link gate command: one committed fixture in, one recomputable record out.
 * Pure evidence-link arithmetic and a deterministic evidence-descent replay over synthetic
 * episodes — no model call, no embedding, no dispatch.
 *
 *   pnpm eval:evidence-link-gate -- --record poc-evidence-link-gate-r354 --write
 *   pnpm eval:evidence-link-gate -- --check --record poc-evidence-link-gate-r354
 *
 * `--check` rebuilds the record from the fixture's own bytes and refuses one whose verdict drifted.
 */
import { readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  EVIDENCE_LINK_GATE_SCHEMA,
  buildEvidenceLinkGate,
  checkEvidenceLinkGate,
  evidenceLinkGateLines,
  sha256Hex,
  type EvidenceLinkInput,
  type EvidenceLinkRecord,
} from '../evidence-link-gate.js';

const HERE = dirname(fileURLToPath(import.meta.url));
const RESULT_DIR =
  process.env['POC_EVIDENCE_LINK_RESULT_DIR'] ??
  process.env['POC_RESULT_DIR'] ??
  join(HERE, '../../../../../eval/results');
const FIXTURE =
  process.env['POC_EVIDENCE_LINK_FIXTURE'] ??
  join(HERE, '../../../../../eval/fixtures/evidence-link-gate.json');
const RECORD_NAME = 'poc-evidence-link-gate';

function fail(message: string): never {
  process.stderr.write(`[evidence-link-gate] ${message}\n`);
  process.exit(1);
}

function inputFromFixture(): EvidenceLinkInput {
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
  const input = parsed as EvidenceLinkInput;
  if (input.schema !== EVIDENCE_LINK_GATE_SCHEMA) {
    fail(
      `fixture schema mismatch: expected ${EVIDENCE_LINK_GATE_SCHEMA}, got ${String(input.schema)}`,
    );
  }
  return {
    ...input,
    source: {
      path: 'eval/fixtures/evidence-link-gate.json',
      sha256: sha256Hex(Buffer.from(text, 'utf8')),
    },
  };
}

async function main(): Promise<void> {
  const argv = process.argv.slice(2);
  const flag = (name: string): string => {
    const index = argv.indexOf(name);
    return index >= 0 && index + 1 < argv.length ? argv[index + 1]! : '';
  };
  const has = (name: string): boolean => argv.includes(name);
  const recordName = flag('--record') || RECORD_NAME;
  const input = inputFromFixture();

  if (has('--check')) {
    let text: string;
    try {
      text = readFileSync(join(RESULT_DIR, `${recordName}.json`), 'utf8');
    } catch {
      fail(`cannot read record ${recordName}`);
    }
    let record: EvidenceLinkRecord;
    try {
      record = JSON.parse(text) as EvidenceLinkRecord;
    } catch {
      fail(`record ${recordName} is not JSON`);
    }
    checkEvidenceLinkGate(record, input);
    for (const line of evidenceLinkGateLines(record)) process.stdout.write(`${line}\n`);
    process.stdout.write('byte-for-byte recompute: ok\n');
    return;
  }

  const record = buildEvidenceLinkGate(input);
  if (has('--write')) {
    mkdirSync(RESULT_DIR, { recursive: true });
    writeFileSync(
      join(RESULT_DIR, `${recordName}.json`),
      `${JSON.stringify(record, null, 2)}\n`,
      'utf8',
    );
  }
  for (const line of evidenceLinkGateLines(record)) process.stdout.write(`${line}\n`);
  if (has('--write')) process.stdout.write(`wrote ${recordName}.json\n`);
}

main().catch((error: unknown) => fail(String(error)));
