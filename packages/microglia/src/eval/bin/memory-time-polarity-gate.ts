/**
 * Memory time-polarity gate command: committed fixture in, recomputable record out.
 *
 *   pnpm eval:memory-time-polarity-gate -- --check --record poc-memory-time-polarity-gate-r393
 *   pnpm eval:memory-time-polarity-gate -- --record poc-memory-time-polarity-gate-r393 --write
 *   pnpm eval:memory-time-polarity-gate -- --derive
 *
 * `--check` rebuilds the record from the fixture bytes and refuses one whose readings drifted.
 * `--derive` reads the official LongMemEval-S fixture and the two committed full records from
 * `POC_TP_LME_FIXTURE`, `POC_TP_WINDOW_RECORD` and `POC_TP_HYBRID_RECORD`.
 */
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  TP_CONFIG,
  TP_GATE_METRIC,
  TP_GATE_SCHEMA,
  buildMemoryTimePolarityGate,
  checkMemoryTimePolarityGate,
  deriveTimePolarityRows,
  findTwinPairs,
  knowledgeUpdateSeeds,
  memoryTimePolarityLines,
  recordItems,
  type MemoryTimePolarityRecord,
  type TpInput,
  type TpSource,
} from '../memory-time-polarity-gate.js';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, '../../../../..');
const RESULT_DIR =
  process.env['POC_TP_RESULT_DIR'] ?? process.env['POC_RESULT_DIR'] ?? join(ROOT, 'eval/results');
const FIXTURE =
  process.env['POC_TP_FIXTURE'] ??
  join(ROOT, 'eval/fixtures/memory-time-polarity-gate.json');
const RECORD_NAME = 'poc-memory-time-polarity-gate-r393';
const FIXTURE_REL = 'eval/fixtures/memory-time-polarity-gate.json';
const WINDOW_REL = 'eval/results/poc-memory-lane-full-lme-window-r391.json';
const HYBRID_REL = 'eval/results/poc-memory-lane-full-lme-r384.json';

const REFERENCE = [
  'Official LongMemEval-S full fixture (sha256 fbad039f9f0d0a80e5661d4cf813ba75df67e4e910aee270d3fe50b955967211), knowledge-update stratum of 78 tasks.',
  'Committed full-split records: R391 window arm (eval/results/poc-memory-lane-full-lme-window-r391.json) and R384 hybrid arm (eval/results/poc-memory-lane-full-lme-r384.json).',
  'Temporal frame lexicon: initially/initial, previously/previous, before, used to, when i (just) started, earlier, originally; everything else is current-state.',
  'Mechanism contrast: conflict-key reversal and last-write-wins return the newest value; verbatim replay returns the oldest; polarity-aware read selects by the question frame.',
];

const NOTES = [
  'This gate asks whether a keyed memory is read at the temporal pole the question names; it makes no model, embedding or network call.',
  'A reversal is a wrong twin answer that reproduces the opposite pole gold value after pronoun- and article-invariant normalisation.',
];

function fail(message: string): never {
  process.stderr.write(`[memory-time-polarity-gate] ${message}\n`);
  process.exit(1);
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

function fixtureInput(text: string): TpInput {
  const parsed = parseJson(text, `fixture ${FIXTURE}`) as Record<string, unknown>;
  if (parsed['schema'] !== TP_GATE_SCHEMA) {
    fail(`fixture schema mismatch: expected ${TP_GATE_SCHEMA}, got ${String(parsed['schema'])}`);
  }
  return {
    ...(parsed as unknown as Omit<TpInput, 'source'>),
    source: { path: FIXTURE_REL, sha256: sha256Hex(text) },
  };
}

function derive(): void {
  const fixturePath = (process.env['POC_TP_LME_FIXTURE'] ?? '').trim();
  const windowPath = (process.env['POC_TP_WINDOW_RECORD'] ?? '').trim();
  const hybridPath = (process.env['POC_TP_HYBRID_RECORD'] ?? '').trim();
  if (fixturePath === '' || windowPath === '' || hybridPath === '') {
    fail('POC_TP_LME_FIXTURE, POC_TP_WINDOW_RECORD and POC_TP_HYBRID_RECORD must name the inputs');
  }
  const fixtureText = readText(fixturePath, 'LongMemEval-S full fixture');
  const windowText = readText(windowPath, 'R391 window record');
  const hybridText = readText(hybridPath, 'R384 hybrid record');
  const seeds = knowledgeUpdateSeeds(parseJson(fixtureText, 'LongMemEval-S full fixture'));
  const twins = findTwinPairs(seeds, TP_CONFIG.twinSimilarity);
  const window = recordItems(parseJson(windowText, 'R391 window record'), 'window');
  const hybrid = recordItems(parseJson(hybridText, 'R384 hybrid record'), 'hybrid');
  const rows = deriveTimePolarityRows(seeds, twins, window, hybrid);
  const fixtureSha = sha256Hex(fixtureText);
  const sources: TpSource[] = [
    {
      arm: 'window',
      record: WINDOW_REL,
      recordSha256: sha256Hex(windowText),
      fixture: 'longmemeval-full.json',
      fixtureSha256: fixtureSha,
      derivedBy: 'pnpm eval:memory-time-polarity-gate -- --derive',
    },
    {
      arm: 'hybrid',
      record: HYBRID_REL,
      recordSha256: sha256Hex(hybridText),
      fixture: 'longmemeval-full.json',
      fixtureSha256: fixtureSha,
      derivedBy: 'pnpm eval:memory-time-polarity-gate -- --derive',
    },
  ];
  const payload = { config: TP_CONFIG, sources, rows, twins };
  const next = {
    schema: TP_GATE_SCHEMA,
    metric: TP_GATE_METRIC,
    source: { path: FIXTURE_REL, sha256: sha256Hex(JSON.stringify(payload)) },
    ...payload,
    reference: REFERENCE,
    notes: NOTES,
  };
  mkdirSync(dirname(FIXTURE), { recursive: true });
  writeFileSync(FIXTURE, `${JSON.stringify(next, null, 2)}\n`, 'utf8');
  process.stdout.write(
    `wrote ${FIXTURE} (${String(rows.length)} rows, ${String(twins.length)} twin pairs)\n`,
  );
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
    const record = parseJson(text, `record ${recordName}`) as MemoryTimePolarityRecord;
    checkMemoryTimePolarityGate(record, input, sha256Hex(fixtureText));
    for (const line of memoryTimePolarityLines(record)) process.stdout.write(`${line}\n`);
    process.stdout.write('byte-for-byte recompute: ok\n');
    return;
  }
  const record = buildMemoryTimePolarityGate(input, sha256Hex(fixtureText));
  if (has('--write')) {
    mkdirSync(RESULT_DIR, { recursive: true });
    writeFileSync(join(RESULT_DIR, `${recordName}.json`), `${JSON.stringify(record, null, 2)}\n`, 'utf8');
  }
  for (const line of memoryTimePolarityLines(record)) process.stdout.write(`${line}\n`);
  if (has('--write')) process.stdout.write(`wrote ${recordName}.json\n`);
}

main();
