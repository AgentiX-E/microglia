/**
 * R298: run the *real* write path over the recorded packs under two identities, and export both stores.
 *
 * R297 priced the family key as a pure function: it grouped the injected texts by key and replayed four
 * admission rules over the groups. That measures the unit, but not the write path — and R298 changed the
 * write path, so the two can no longer be assumed equal. This harness distils the same recordings twice,
 * once with `identity: 'statement'` and once with `identity: 'family'`, and writes both stores out with
 * the variant list of each item, so a reader can score them with the same rules the R297 report used.
 *
 * Deliberately not measured here: the packs' outcomes. They belong to the case, not to the item, and the
 * joiner is in `experiments/r298/identity_replay.py` where the same rules already live.
 *
 * Cost: zero model calls. The interpreter is the recording itself.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  defaultPolicy,
  fixedClock,
  mulberry32,
  type DistillCandidate,
  type FeedbackEvent,
  type KnowledgeItem,
} from '../../protocol/index.js';
import { EmbeddedMemory, MemoryJournal } from '../../memory/index.js';
import { distill, type DistillReport } from '../../distill/index.js';
import { repoRoot } from './lib.js';

const REPO = repoRoot('.');
const RESULT_DIR = join(REPO, 'eval', 'results');
const OUT = join(REPO, 'eval', 'results', 'r298-identity.json');
const AT = 1_700_000_000_000;
const TASK = 'bird.answer';

/** The classification R294a declared from the text before joining outcomes; reused verbatim. */
const AGGREGATE = /\b(count|sum|avg|min|max)\b/i;

type Case = {
  readonly id: string;
  readonly db: string;
  readonly texts: readonly string[];
};

function load(file: string, stride: number): readonly Case[] {
  const document = JSON.parse(readFileSync(join(RESULT_DIR, file), 'utf8')) as {
    per_case: readonly { id: string; dbId: string; injected?: readonly string[] }[];
  };
  const cases: Case[] = [];
  for (const [index, entry] of document.per_case.entries()) {
    if (index % stride !== 0) continue;
    const texts = (entry.injected ?? []).filter((text) => text.trim().length > 0);
    if (texts.length === 0) continue;
    cases.push({ id: entry.id, db: entry.dbId, texts });
  }
  return cases;
}

function candidatesOf(entry: Case, at: number): readonly DistillCandidate[] {
  return entry.texts.map((text, index) => ({
    namespace: 'bird',
    // `procedure` for the aggregate shapes and `constraint` for the rest: the classification R294a
    // declared, spelled in the kinds the product has.
    kind: AGGREGATE.test(text) ? 'procedure' : 'constraint',
    scope: { task: TASK, domain: entry.db, schemaDigest: entry.db },
    statement: text,
    evidence: {
      feedbackId: `${entry.id}#${String(index)}`,
      runId: entry.id,
      taskId: entry.id,
      at,
      weight: 0.9,
    },
    trust: 0.9,
    dedupeKey: `${entry.id}#${String(index)}`,
  }));
}

function eventOf(entry: Case, id: string, at: number): FeedbackEvent {
  // The id is the claim's, not re-derived: a recording id already contains `#` (`db#question`), so
  // splitting it to rebuild the claim id silently collapsed every event of a case onto one id.
  return {
    schema: 'microglia.feedback/1',
    id,
    at,
    namespace: 'bird',
    sessionId: entry.id,
    runId: entry.id,
    task: TASK,
    taskId: entry.id,
    kind: 'outcome',
    actor: { type: 'system', id: 'recording' },
    trust: 0.9,
    signal: { type: 'outcome', ok: true, code: 'RECORDED' },
    provenance: { knowledgeIds: [] },
    redactions: 0,
  } as FeedbackEvent;
}

type ExportedItem = {
  readonly id: string;
  readonly statement: string;
  readonly kind: string;
  readonly scope: Record<string, string>;
  readonly polarity: string | null;
  readonly status: string;
  readonly observations: number;
  readonly support: number;
  readonly feedbackIds: readonly string[];
  /** Distinct tasks behind the item: the unit the admission floor counts. */
  readonly caseIds: readonly string[];
  readonly variants: readonly string[];
};

function exportItem(item: KnowledgeItem, variants: ReadonlyMap<string, string>): ExportedItem {
  const observations = new Set(item.evidence.map((row) => row.taskId ?? row.runId));
  return {
    id: item.id,
    statement: item.statement,
    kind: item.kind,
    scope: item.scope as unknown as Record<string, string>,
    polarity: item.polarity ?? null,
    status: item.status,
    observations: observations.size,
    support: Number(item.support.toFixed(6)),
    feedbackIds: item.evidence.map((row) => row.feedbackId),
    caseIds: [...observations].sort(),
    variants: [...new Set(item.evidence.map((row) => variants.get(row.feedbackId) ?? ''))].filter(
      (text) => text !== '',
    ),
  };
}

type Arm = {
  readonly items: readonly ExportedItem[];
  readonly report: DistillReport;
  readonly retired: number;
};

type ArmSpec = {
  readonly name: string;
  readonly identity: 'statement' | 'family';
  readonly mergeFloor?: number;
};

async function runArm(cases: readonly Case[], spec: ArmSpec): Promise<Arm> {
  const memory = await EmbeddedMemory.open(new MemoryJournal());
  const variants = new Map<string, string>();
  const byEvent = new Map<string, DistillCandidate>();
  for (const [index, entry] of cases.entries()) {
    const at = AT + index;
    for (const candidate of candidatesOf(entry, at)) {
      const id = candidate.evidence.feedbackId;
      variants.set(id, candidate.statement);
      // One event per claim, and the interpreter answers with exactly that claim: a candidate may only
      // cite the event that produced it, which the write path screens.
      byEvent.set(id, candidate);
      await memory.appendEvent(eventOf(entry, id, at));
    }
  }
  const report = await distill({
    memory,
    policy: defaultPolicy,
    clock: fixedClock(AT + cases.length),
    random: mulberry32(29),
    identity: spec.identity,
    ...(spec.mergeFloor === undefined ? {} : { mergeFloor: spec.mergeFloor }),
    // Generalisation is off in every arm: it widens a scope across domains, and the comparison is about
    // identity within one.
    generalize: false,
    // Contradiction resolution is off in both arms: it acts on payload disagreement, and the recordings
    // carry no payload, so leaving it on would add a second difference between the arms.
    resolveContradictions: false,
    interpreter: ({ event }) => {
      const candidate = byEvent.get(event.id);
      return candidate === undefined ? [] : [candidate];
    },
  });
  const all = await memory.listKnowledge({ status: 'all' });
  await memory.close();
  return {
    items: all.map((item) => exportItem(item, variants)),
    report,
    retired: all.filter((item) => item.status === 'retired').length,
  };
}

async function main(): Promise<void> {
  const folds: Record<string, unknown> = {};
  for (const [name, file, stride] of [
    ['dev', 'poc-sota-bird-dev.json', 1],
    ['train', 'poc-sota-bird-train.json', 5],
  ] as const) {
    const cases = load(file, stride);
    const specs: readonly ArmSpec[] = [
      { name: 'statement', identity: 'statement' },
      { name: 'family', identity: 'family' },
      // The shape-only arm R297 replayed: the key decides and the wording guard is off. It is the only
      // way to say what the guard costs rather than assert that it is worth its price.
      { name: 'family_shape_only', identity: 'family', mergeFloor: 0 },
    ];
    const arms: Record<string, unknown> = {};
    for (const spec of specs) {
      const result = await runArm(cases, spec);
      arms[spec.name] = {
        items: result.items.length,
        retired: result.retired,
        merged: result.report.merged,
        mergedWording: result.report.mergedWording,
        created: result.report.created,
        store: result.items,
      };
      process.stderr.write(
        `${name}/${spec.name}: items=${String(result.items.length)} ` +
          `mergedWording=${String(result.report.mergedWording)}\n`,
      );
    }
    folds[name] = {
      n: cases.length,
      texts: cases.reduce((sum, entry) => sum + entry.texts.length, 0),
      stride,
      arms,
    };
  }

  const report = {
    schema: 'microglia/r298/identity-replay/1',
    note:
      'the product write path over recorded packs; scoring lives in experiments/r298/identity_replay.py, ' +
      'and both arms differ only in `identity`',
    generator: 'packages/microglia/src/eval/bin/identity-replay.ts',
    folds,
  };
  mkdirSync(join(REPO, 'eval', 'results'), { recursive: true });
  writeFileSync(OUT, `${JSON.stringify(report, null, 2)}\n`);
  process.stdout.write(`${OUT}\n`);
}

await main();
