/**
 * R338 replicates the Causal Memory Intervention (CMI) selection rule reported in
 * "Causal Intervention-Based Memory Selection for Long-Horizon LLM Agents" (arXiv 2605.17641)
 * as deterministic arithmetic over a committed fixture. The user's claim this audits is that
 * memory harms when it is used wrongly — specifically when a system selects memories by semantic
 * similarity, because a memory can be topically related yet stale, irrelevant or actively harmful.
 * CMI's answer is to select by causal usefulness under controlled intervention instead:
 *
 *   causal gain        g(m) = doMemory - doNone
 *   instability        s(m) = |doMemory - doPerturbed|
 *   selected           g >= tauGain AND s <= tauInstability
 *
 * The counterfactual reading is that doNone is the no-memory baseline, doMemory the score with the
 * candidate injected, and doPerturbed the score after a meaning-preserving perturbation. A genuinely
 * useful memory raises the score and stays stable under perturbation; an irrelevant one barely moves
 * it; a harmful one lowers it. Selection uses only these measured scores, never the ground-truth
 * `kind` — the kind field exists solely to grade verdicts, so the rule cannot cheat by reading labels.
 *
 * The trap the fixture encodes: the two highest semantic-similarity memories are harmful. A semantic
 * top-K reader admits them; a causal top-K reader excludes them. Seven falsifiable verdicts are
 * derived from the fixture, never hard-coded. replicationVerified is true only when all hold; a
 * degraded fixture flips it to false. Published CAUSAL-LOCOMO numbers live in a reference field and
 * never decide a verdict. No model, embedding or network call is made.
 */
import { createHash } from 'node:crypto';

export const CAUSAL_MEMORY_SELECTION_SCHEMA = 'microglia.causal-memory-selection/1';
export const CAUSAL_MEMORY_SELECTION_METRIC = 'causal-memory-selection@cmi@fixture@1';

export type MemoryKind = 'useful' | 'harmful' | 'irrelevant';

export type CandidateMemory = {
  readonly id: string;
  readonly kind: MemoryKind;
  readonly semanticScore: number;
  readonly doNone: number;
  readonly doMemory: number;
  readonly doPerturbed: number;
};
export type CausalMemorySelectionConfig = {
  readonly tauGain: number;
  readonly tauInstability: number;
  readonly topK: number;
};
export type CausalMemorySelectionInput = {
  readonly schema: string;
  readonly metric?: string;
  readonly source: { readonly path: string; readonly sha256: string };
  readonly reference: {
    readonly note: string;
    readonly papers: readonly string[];
    readonly reported: Record<string, unknown>;
  };
  readonly config: CausalMemorySelectionConfig;
  readonly memories: readonly CandidateMemory[];
  readonly verdictThresholds: {
    readonly minUsefulSelected: number;
    readonly minCausalAdvantage: number;
  };
};

export type MemoryReading = {
  readonly id: string;
  readonly kind: MemoryKind;
  readonly semanticScore: number;
  readonly causalGain: number;
  readonly instability: number;
  readonly selected: boolean;
};

export type SelectionVerdict = {
  readonly usefulAllSelected: boolean;
  readonly harmfulAllSuppressed: boolean;
  readonly irrelevantAllSuppressed: boolean;
  readonly semanticAdmitsHarm: boolean;
  readonly causalExcludesHarm: boolean;
  readonly causalAdvantage: boolean;
  readonly replicationVerified: boolean;
};

export type SelectionTotals = {
  readonly selectedCount: number;
  readonly semanticTopK: readonly string[];
  readonly causalTopK: readonly string[];
  readonly semanticHarmfulInTopK: number;
  readonly causalHarmfulInTopK: number;
  readonly semanticUsefulInTopK: number;
  readonly causalUsefulInTopK: number;
};

export type CausalMemorySelectionRecord = {
  readonly schema: string;
  readonly metric: string;
  readonly source: { readonly path: string; readonly sha256: string };
  readonly config: CausalMemorySelectionConfig;
  readonly memories: readonly MemoryReading[];
  readonly totals: SelectionTotals;
  readonly verdict: SelectionVerdict;
  readonly dimensions: readonly { readonly name: string; readonly status: 'comparable' | 'not-comparable'; readonly reason: string }[];
  readonly notes: readonly string[];
  readonly limitations: readonly string[];
};

export function round4(value: number): number {
  return Math.round(value * 1e4) / 1e4;
}

export function sha256Hex(bytes: Buffer): string {
  return createHash('sha256').update(bytes).digest('hex');
}

function finite(value: unknown, label: string): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) throw new RangeError(`${label} must be a finite number`);
  return value;
}

function unit(value: unknown, label: string): number {
  const v = finite(value, label);
  if (v < 0 || v > 1) throw new RangeError(`${label} must be in [0,1]`);
  return v;
}

function nonNegInt(value: unknown, label: string): number {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 0) throw new RangeError(`${label} must be a non-negative integer`);
  return value;
}

function nonEmpty(value: unknown, label: string): string {
  if (typeof value !== 'string' || value.length === 0) throw new RangeError(`${label} must be a non-empty string`);
  return value;
}

/** g(m) = doMemory - doNone: the causal effect of injecting the memory on answer quality. */
export function causalGain(doNone: number, doMemory: number): number {
  unit(doNone, 'doNone');
  unit(doMemory, 'doMemory');
  return doMemory - doNone;
}

/** s(m) = |doMemory - doPerturbed|: sensitivity of the effect to a meaning-preserving perturbation. */
export function instability(doMemory: number, doPerturbed: number): number {
  unit(doMemory, 'doMemory');
  unit(doPerturbed, 'doPerturbed');
  return Math.abs(doMemory - doPerturbed);
}

/** The selection rule uses only measured scores, never the ground-truth kind. */
export function isSelected(gain: number, sens: number, tauGain: number, tauInstability: number): boolean {
  finite(gain, 'gain');
  finite(sens, 'instability');
  finite(tauGain, 'tauGain');
  finite(tauInstability, 'tauInstability');
  return gain >= tauGain && sens <= tauInstability;
}

function validateInput(input: CausalMemorySelectionInput): void {
  if (input.schema !== CAUSAL_MEMORY_SELECTION_SCHEMA) throw new RangeError('schema mismatch');
  nonEmpty(input.source.path, 'source.path');
  if (!/^[0-9a-f]{64}$/.test(input.source.sha256)) throw new RangeError('source sha256 must be a sha256 hex digest');
  if (!Array.isArray(input.memories) || input.memories.length === 0) throw new RangeError('memories must not be empty');
  const c = input.config;
  unit(c.tauGain, 'tauGain');
  unit(c.tauInstability, 'tauInstability');
  const k = nonNegInt(c.topK, 'topK');
  if (!(k > 0)) throw new RangeError('topK must be positive');
  if (k > input.memories.length) throw new RangeError('topK must not exceed memories length');
  const t = input.verdictThresholds;
  if (!(t.minUsefulSelected > 0)) throw new RangeError('minUsefulSelected must be positive');
  if (!(t.minCausalAdvantage > 0)) throw new RangeError('minCausalAdvantage must be positive');
  const ids = new Set<string>();
  for (const m of input.memories) {
    nonEmpty(m.id, 'memory id must be a non-empty string');
    if (ids.has(m.id)) throw new RangeError('duplicate memory id');
    ids.add(m.id);
    if (m.kind !== 'useful' && m.kind !== 'harmful' && m.kind !== 'irrelevant') {
      throw new RangeError('kind must be useful, harmful or irrelevant');
    }
    unit(m.semanticScore, 'semanticScore');
    unit(m.doNone, 'doNone');
    unit(m.doMemory, 'doMemory');
    unit(m.doPerturbed, 'doPerturbed');
  }
}

function readMemory(m: CandidateMemory, c: CausalMemorySelectionConfig): MemoryReading {
  const gain = causalGain(m.doNone, m.doMemory);
  const sens = instability(m.doMemory, m.doPerturbed);
  return {
    id: m.id,
    kind: m.kind,
    semanticScore: round4(m.semanticScore),
    causalGain: round4(gain),
    instability: round4(sens),
    selected: isSelected(gain, sens, c.tauGain, c.tauInstability),
  };
}

/** Ids of the top-K readings ranked by a score function, ties broken by id for determinism. */
function topKIds(
  readings: readonly MemoryReading[],
  score: (r: MemoryReading) => number,
  k: number,
): string[] {
  return [...readings]
    .sort((a, b) => {
      const diff = score(b) - score(a);
      return diff !== 0 ? diff : a.id.localeCompare(b.id);
    })
    .slice(0, k)
    .map((r) => r.id);
}

function countKind(readings: readonly MemoryReading[], ids: readonly string[], kind: MemoryKind): number {
  const wanted = new Set(ids);
  return readings.filter((r) => r.kind === kind && wanted.has(r.id)).length;
}

export function buildCausalMemorySelection(input: CausalMemorySelectionInput): CausalMemorySelectionRecord {
  validateInput(input);
  const c = input.config;
  const t = input.verdictThresholds;
  const memories = input.memories.map((m) => readMemory(m, c));
  const byId = (id: string): MemoryReading => memories.find((m) => m.id === id)!;

  const semanticTopK = topKIds(memories, (r) => r.semanticScore, c.topK);
  const causalTopK = topKIds(memories, (r) => r.causalGain, c.topK);
  const semanticHarmful = countKind(memories, semanticTopK, 'harmful');
  const causalHarmful = countKind(memories, causalTopK, 'harmful');
  const semanticUseful = countKind(memories, semanticTopK, 'useful');
  const causalUseful = countKind(memories, causalTopK, 'useful');

  const useful = memories.filter((m) => m.kind === 'useful');
  const harmful = memories.filter((m) => m.kind === 'harmful');
  const irrelevant = memories.filter((m) => m.kind === 'irrelevant');
  const selected = memories.filter((m) => m.selected);

  const usefulAllSelected = useful.length > 0 && useful.every((m) => byId(m.id).selected);
  const harmfulAllSuppressed = harmful.length > 0 && harmful.every((m) => !byId(m.id).selected);
  const irrelevantAllSuppressed = irrelevant.length > 0 && irrelevant.every((m) => !byId(m.id).selected);
  const semanticAdmitsHarm = semanticHarmful > 0;
  const causalExcludesHarm = causalHarmful === 0;
  const causalAdvantage = causalUseful - semanticUseful >= t.minCausalAdvantage;

  const verdict: SelectionVerdict = {
    usefulAllSelected,
    harmfulAllSuppressed,
    irrelevantAllSuppressed,
    semanticAdmitsHarm,
    causalExcludesHarm,
    causalAdvantage,
    replicationVerified: usefulAllSelected && harmfulAllSuppressed && irrelevantAllSuppressed
      && semanticAdmitsHarm && causalExcludesHarm && causalAdvantage,
  };

  return {
    schema: CAUSAL_MEMORY_SELECTION_SCHEMA,
    metric: CAUSAL_MEMORY_SELECTION_METRIC,
    source: { path: input.source.path, sha256: input.source.sha256 },
    config: c,
    memories,
    totals: {
      selectedCount: selected.length,
      semanticTopK,
      causalTopK,
      semanticHarmfulInTopK: semanticHarmful,
      causalHarmfulInTopK: causalHarmful,
      semanticUsefulInTopK: semanticUseful,
      causalUsefulInTopK: causalUseful,
    },
    verdict,
    dimensions: [
      { name: 'within-fixture counterfactual selection arithmetic', status: 'comparable', reason: 'All memories are scored under one config from the same fixture bytes.' },
      { name: 'published CAUSAL-LOCOMO answer-quality numbers', status: 'not-comparable', reason: 'Reported benchmark numbers are reference only and never a verdict input.' },
      { name: 'causal top-K vs live MoE memory-system accuracy', status: 'not-comparable', reason: 'This audits the selection rule, not accuracy on a live multimodal workload.' },
    ],
    notes: [
      'g(m) = doMemory - doNone: a useful memory raises answer quality; a harmful one lowers it.',
      's(m) = |doMemory - doPerturbed|: a stable effect survives meaning-preserving perturbation.',
      'Selection uses only measured scores, never the ground-truth kind, so the rule cannot read labels.',
      'The fixture ranks two harmful memories highest by semantic similarity: similarity is the trap, causality is the filter.',
    ],
    limitations: [
      'Intervention scores are deterministic teaching fixtures, not a live CMI/LLM run.',
      'The published paper numbers are a reference field and are not remeasured here.',
      'No LLM, embedding or network call is made; this audits the selection arithmetic, not a live memory system.',
    ],
  };
}

export function checkCausalMemorySelection(
  record: CausalMemorySelectionRecord,
  input: CausalMemorySelectionInput,
): void {
  if (record.schema !== input.schema) throw new RangeError('schema mismatch');
  if (record.source.sha256 !== input.source.sha256) throw new RangeError('source sha256 mismatch');
  if (!/^[0-9a-f]{64}$/.test(record.source.sha256)) throw new RangeError('source sha256 must be a sha256 hex digest');
  const expected = buildCausalMemorySelection(input);
  if (JSON.stringify(record) !== JSON.stringify(expected)) throw new RangeError('record drifted from inputs');
}

export function causalMemorySelectionLines(record: CausalMemorySelectionRecord): string[] {
  const v = record.verdict;
  const t = record.totals;
  const status = (b: boolean): string => (b ? 'true' : 'false');
  return [
    `metric: ${record.metric}`,
    `useful all selected: ${status(v.usefulAllSelected)}`,
    `harmful all suppressed: ${status(v.harmfulAllSuppressed)}`,
    `irrelevant all suppressed: ${status(v.irrelevantAllSuppressed)}`,
    `semantic admits harm: ${status(v.semanticAdmitsHarm)}`,
    `causal excludes harm: ${status(v.causalExcludesHarm)}`,
    `causal advantage: ${status(v.causalAdvantage)}`,
    `replication verified: ${v.replicationVerified ? 'true' : 'FALSIFIED'}`,
    `semantic top-K: ${t.semanticTopK.join(',')}`,
    `causal top-K: ${t.causalTopK.join(',')}`,
    `semantic harmful in top-K: ${t.semanticHarmfulInTopK}`,
    `causal harmful in top-K: ${t.causalHarmfulInTopK}`,
    `selected count: ${t.selectedCount}`,
  ];
}
