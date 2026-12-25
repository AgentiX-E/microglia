/**
 * Answer-seeded evidence headroom command: committed fixture in, recomputable headroom record out.
 *
 *   pnpm eval:memory-locomo-read-policy-seeded-headroom-gate -- --derive
 *   pnpm eval:memory-locomo-read-policy-seeded-headroom-gate -- --record poc-memory-locomo-read-policy-seeded-headroom-gate-r423 --write
 *   pnpm eval:memory-locomo-read-policy-seeded-headroom-gate -- --check --record poc-memory-locomo-read-policy-seeded-headroom-gate-r423
 *
 * `--derive` reads the official LoCoMo full fixture, the committed R418 staged record and the R422
 * evidence-gate fixture, measures per-row whether an evidence turn of the row sits inside the
 * current question-only selection and inside the answer-seeded selection, prices the seeded prompts
 * at the peak rate card for the 434 re-probed rows, and writes the fixture. `--check` recomputes
 * the record from the fixture bytes with no model call.
 */
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildPremiseCheckPrompt } from '../../memory/premise-rescue.js';
import { locomoTasks, type LocomoTask } from '../memory-lane-adapters.js';
import { worstCaseCallCny } from '../memory-lane-dispatch.js';
import { locomoPackTurns } from '../memory-locomo-premise-gate.js';
import {
  READ_POLICY_EVIDENCE_LIMITS,
  selectWiderCheckEvidence,
  selectWiderRescueEvidence,
} from '../memory-locomo-read-policy-evidence-gate.js';
import {
  READ_POLICY_SEEDED_CONFIG,
  READ_POLICY_SEEDED_HEADROOM_METRIC,
  READ_POLICY_SEEDED_HEADROOM_SCHEMA,
  READ_POLICY_SEEDED_LIMITS,
  buildAttributionRescuePrompt,
  buildReadPolicySeededHeadroomGate,
  checkReadPolicySeededHeadroomGate,
  readPolicySeededHeadroomGateLines,
  selectSeededCheckEvidence,
  selectSeededRescueEvidence,
  type ReadPolicySeededCategory,
  type ReadPolicySeededInput,
  type ReadPolicySeededProbe,
  type ReadPolicySeededRow,
  type ReadPolicySeededSource,
} from '../memory-locomo-read-policy-seeded-headroom-gate.js';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, '../../../../..');
const RESULT_DIR =
  process.env['POC_LPSS_RESULT_DIR'] ?? process.env['POC_RESULT_DIR'] ?? join(ROOT, 'eval/results');
const FIXTURE =
  process.env['POC_LPSS_FIXTURE'] ?? join(ROOT, 'eval/fixtures/memory-locomo-read-policy-seeded-headroom-gate.json');
const FIXTURE_REL = 'eval/fixtures/memory-locomo-read-policy-seeded-headroom-gate.json';
const RECORD_NAME = 'poc-memory-locomo-read-policy-seeded-headroom-gate-r423';
const R418_RECORD_REL = 'eval/results/poc-memory-lane-full-locomo-staged-r418.json';
const PREVIOUS_FIXTURE_REL = 'eval/fixtures/memory-locomo-read-policy-evidence-gate.json';
const LOCOMO_FIXTURE_REL = 'locomo-full.json';

const REFERENCE = [
  'Official LoCoMo full fixture (10 conversations, 1,986 questions: 1,540 answerable and 446 adversarial).',
  'Committed R418 full-split staged record of the default LoCoMo window arm with readPolicy=premise-rescue (eval/results/poc-memory-lane-full-locomo-staged-r418.json).',
  'Committed R422 evidence-gate fixture naming the 434 rows R422 re-probed (recordedOutcome abstained) and their recorded outcomes.',
  'Current selection eval/memory-locomo-read-policy-evidence-gate selectWiderCheckEvidence and selectWiderRescueEvidence (question stems only, 4 turns, 300 characters).',
  'Seeded selection eval/memory-locomo-read-policy-seeded-headroom-gate selectSeededCheckEvidence and selectSeededRescueEvidence (question stems weight 1 plus base-answer stems weight 2, 4 turns, 300 characters).',
  'Tokens: memory/polarity-read.contentWords stopwords and protocol/stem.stemToken.',
];

const NOTES = [
  'The gate replays the 434 R422 re-probed rows and their rendered packs to compare question-only and answer-seeded evidence visibility; no model, embedding or network call is made.',
  'The registered probe re-reads the 434 rows with the seeded selection and the attribution-strict rescue prompt, at most 868 calls, ceiling 900 calls and 3 CNY; the expected range is 0.30 to 0.70 CNY.',
];

function fail(message: string): never {
  process.stderr.write(`[memory-read-policy-seeded-headroom] ${message}\n`);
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
    fail(`cannot read ${name} at ${path}`);
  }
}

function parseJson(text: string, name: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    fail(`${name} is not valid JSON`);
  }
}

function norm(text: string): string {
  return text.replace(/\s+/g, ' ').trim();
}

type EvidenceTurn = { readonly id: string; readonly speaker: string; readonly text: string };

function parseEvidenceTurns(rendered: string): readonly EvidenceTurn[] {
  const markers = [...rendered.matchAll(/\[(D\d+:\d+) @[^\]]*\]\s*/g)];
  return markers.map((marker, index) => {
    const start = marker.index! + marker[0].length;
    const end = index + 1 < markers.length ? markers[index + 1]!.index! : rendered.length;
    const raw = rendered.slice(start, end);
    const colon = raw.indexOf(':');
    const speaker = colon >= 0 ? raw.slice(0, colon).trim() : '';
    const text = colon >= 0 ? raw.slice(colon + 1).trim() : raw.trim();
    return { id: marker[1]!, speaker, text };
  });
}

function selectedCarriesEvidence(
  selected: readonly { readonly speaker: string; readonly text: string }[],
  evidence: readonly EvidenceTurn[],
): boolean {
  return evidence.some((turn) =>
    selected.some((entry) => {
      if (entry.speaker !== turn.speaker) return false;
      const chosen = norm(entry.text);
      const prefix = chosen.slice(0, Math.min(60, chosen.length));
      return norm(turn.text).startsWith(prefix);
    }),
  );
}

type Materials = {
  readonly locomoText: string;
  readonly recordText: string;
  readonly previousText: string;
  readonly taskById: ReadonlyMap<string, LocomoTask>;
  readonly rows: {
    readonly id: string;
    readonly category: ReadPolicySeededCategory;
    readonly adversarial: boolean;
    readonly baseCorrect: boolean;
    readonly rendered: string;
    readonly answer: string;
  }[];
};

function loadMaterials(): Materials {
  const locomoPath = (process.env['POC_LPSS_LOCOMO_FIXTURE'] ?? '/tmp/full-fixtures/locomo-full.json').trim();
  const locomoText = readText(locomoPath, 'LoCoMo full fixture');
  const recordPath = (process.env['POC_LPSS_RECORD'] ?? '').trim() || join(ROOT, R418_RECORD_REL);
  const recordText = readText(recordPath, 'R418 staged record');
  const previousPath = (process.env['POC_LPSS_PREVIOUS'] ?? '').trim() || join(ROOT, PREVIOUS_FIXTURE_REL);
  const previousText = readText(previousPath, 'R422 evidence-gate fixture');
  const locomo = parseJson(locomoText, 'LoCoMo full fixture');
  const record = parseJson(recordText, 'R418 staged record');
  const previous = parseJson(previousText, 'R422 evidence-gate fixture');
  if (!isRecord(record) || !Array.isArray(record['items'])) fail('R418 staged record must carry items');
  if (!isRecord(previous) || !Array.isArray(previous['rows'])) fail('R422 evidence-gate fixture must carry rows');
  const itemById = new Map<string, { rendered: string; answer: string }>();
  for (const raw of record['items'] as unknown[]) {
    if (!isRecord(raw) || typeof raw['id'] !== 'string') fail('R418 item is malformed');
    const pack = raw['pack'];
    const answer = raw['answer'];
    if (!isRecord(pack) || typeof pack['rendered'] !== 'string' || !isRecord(answer) || typeof answer['reply'] !== 'string') {
      fail(`R418 item ${raw['id']} must carry a rendered pack and a reply`);
    }
    itemById.set(raw['id'], { rendered: pack['rendered'], answer: answer['reply'] });
  }
  const rows: Materials['rows'] = [];
  for (const raw of previous['rows'] as unknown[]) {
    if (
      !isRecord(raw) ||
      typeof raw['id'] !== 'string' ||
      typeof raw['category'] !== 'number' ||
      typeof raw['adversarial'] !== 'boolean' ||
      typeof raw['baseCorrect'] !== 'boolean' ||
      raw['recordedOutcome'] !== 'abstained'
    ) {
      continue;
    }
    const item = itemById.get(raw['id']);
    if (item === undefined) fail(`R422 fixture names a row the R418 record does not carry: ${raw['id']}`);
    rows.push({
      id: raw['id'],
      category: raw['category'] as ReadPolicySeededCategory,
      adversarial: raw['adversarial'],
      baseCorrect: raw['baseCorrect'],
      rendered: item.rendered,
      answer: item.answer,
    });
  }
  if (rows.length !== READ_POLICY_SEEDED_CONFIG.probeRows) {
    fail(`expected ${String(READ_POLICY_SEEDED_CONFIG.probeRows)} re-probed rows, found ${String(rows.length)}`);
  }
  const taskById = new Map<string, LocomoTask>();
  for (const task of locomoTasks(locomo)) taskById.set(task.id, task);
  return { locomoText, recordText, previousText, taskById, rows };
}

function buildRows(materials: Materials): { rows: readonly ReadPolicySeededRow[]; probe: ReadPolicySeededProbe } {
  const rows: ReadPolicySeededRow[] = [];
  let checkPromptChars = 0;
  let rescuePromptChars = 0;
  let maxCheckPromptChars = 0;
  let maxRescuePromptChars = 0;
  let worstCaseCny = 0;
  const maxOutput = 16;
  for (const row of materials.rows) {
    const task = materials.taskById.get(row.id);
    if (task === undefined) fail(`official fixture is missing ${row.id}`);
    const turns = locomoPackTurns(row.rendered);
    const evidence = parseEvidenceTurns(row.rendered);
    const speakers = [...new Set(task.history.map((message) => message.speaker))];
    const evidenceTurns = evidence.filter((turn) => task.evidence.includes(turn.id));
    const inPack = evidenceTurns.length > 0;
    const currentCheck = selectedCarriesEvidence(
      selectWiderCheckEvidence(turns, task.question, speakers, READ_POLICY_EVIDENCE_LIMITS),
      evidenceTurns,
    );
    const currentRescue = selectedCarriesEvidence(
      selectWiderRescueEvidence(turns, task.question, speakers, READ_POLICY_EVIDENCE_LIMITS),
      evidenceTurns,
    );
    const seededCheckTurns = selectSeededCheckEvidence(
      turns,
      task.question,
      row.answer,
      speakers,
      READ_POLICY_SEEDED_LIMITS,
    );
    const seededRescueTurns = selectSeededRescueEvidence(
      turns,
      task.question,
      row.answer,
      speakers,
      READ_POLICY_SEEDED_LIMITS,
    );
    const checkPrompt = buildPremiseCheckPrompt(task.question, seededCheckTurns);
    const rescuePrompt = buildAttributionRescuePrompt(task.question, seededRescueTurns, speakers);
    checkPromptChars += checkPrompt.length;
    rescuePromptChars += rescuePrompt.length;
    maxCheckPromptChars = Math.max(maxCheckPromptChars, checkPrompt.length);
    maxRescuePromptChars = Math.max(maxRescuePromptChars, rescuePrompt.length);
    worstCaseCny +=
      worstCaseCallCny(checkPrompt.length, maxOutput, 'deepseek-flash') +
      worstCaseCallCny(rescuePrompt.length, maxOutput, 'deepseek-flash');
    rows.push({
      id: row.id,
      category: row.category,
      adversarial: row.adversarial,
      baseCorrect: row.baseCorrect,
      inPack,
      currentCheck,
      currentRescue,
      seededCheck: selectedCarriesEvidence(seededCheckTurns, evidenceTurns),
      seededRescue: selectedCarriesEvidence(seededRescueTurns, evidenceTurns),
      checkPromptChars: checkPrompt.length,
      rescuePromptChars: rescuePrompt.length,
    });
  }
  const config = READ_POLICY_SEEDED_CONFIG;
  return {
    rows,
    probe: {
      rows: rows.length,
      maxCalls: rows.length * 2,
      checkPromptChars,
      rescuePromptChars,
      maxCheckPromptChars,
      maxRescuePromptChars,
      worstCaseCny: Math.round(worstCaseCny * 10000) / 10000,
      ceilingCalls: config.probeCeilingCalls,
      ceilingCny: config.probeCeilingCny,
      expectedCnyLow: config.probeExpectedCnyLow,
      expectedCnyHigh: config.probeExpectedCnyHigh,
    },
  };
}

function derive(): void {
  const materials = loadMaterials();
  const { rows, probe } = buildRows(materials);
  const sources: ReadPolicySeededSource[] = [
    {
      record: R418_RECORD_REL,
      recordSha256: sha256Hex(materials.recordText),
      fixture: PREVIOUS_FIXTURE_REL,
      fixtureSha256: sha256Hex(materials.previousText),
      derivedBy: 'pnpm eval:memory-locomo-read-policy-seeded-headroom-gate -- --derive',
    },
  ];
  const payload = { config: READ_POLICY_SEEDED_CONFIG, sources, probe, rows };
  const next = {
    schema: READ_POLICY_SEEDED_HEADROOM_SCHEMA,
    metric: READ_POLICY_SEEDED_HEADROOM_METRIC,
    source: { path: FIXTURE_REL, sha256: sha256Hex(JSON.stringify(payload)) },
    ...payload,
    reference: REFERENCE,
    notes: NOTES,
  };
  mkdirSync(dirname(FIXTURE), { recursive: true });
  writeFileSync(FIXTURE, `${JSON.stringify(next)}\n`, 'utf8');
  process.stdout.write(
    `wrote ${FIXTURE} (${String(rows.length)} rows, worstCaseCny=${probe.worstCaseCny.toFixed(4)})\n`,
  );
}

function fixtureInput(text: string): ReadPolicySeededInput {
  const parsed = parseJson(text, `fixture ${FIXTURE}`) as Record<string, unknown>;
  if (parsed['schema'] !== READ_POLICY_SEEDED_HEADROOM_SCHEMA) {
    fail(`fixture schema mismatch: expected ${READ_POLICY_SEEDED_HEADROOM_SCHEMA}, got ${String(parsed['schema'])}`);
  }
  return {
    ...(parsed as unknown as Omit<ReadPolicySeededInput, 'source'>),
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
    const record = parseJson(text, `record ${recordName}`) as Parameters<typeof checkReadPolicySeededHeadroomGate>[0];
    checkReadPolicySeededHeadroomGate(record, input, sha256Hex(fixtureText));
    for (const line of readPolicySeededHeadroomGateLines(record)) process.stdout.write(`${line}\n`);
    process.stdout.write('byte-for-byte recompute: ok\n');
    return;
  }
  const record = buildReadPolicySeededHeadroomGate(input, sha256Hex(fixtureText));
  if (has('--write')) {
    mkdirSync(RESULT_DIR, { recursive: true });
    writeFileSync(join(RESULT_DIR, `${recordName}.json`), `${JSON.stringify(record, null, 2)}\n`, 'utf8');
  }
  for (const line of readPolicySeededHeadroomGateLines(record)) process.stdout.write(`${line}\n`);
  if (has('--write')) process.stdout.write(`wrote ${recordName}.json\n`);
}

main();
