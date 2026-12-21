/**
 * R352 — substrate routing: why retrieving more memory can help factual recall and hurt
 * sequential decisions, and how a regime-routed read budget recovers both.
 *
 * ## The gap this closes (standing directive 8: why memory hurts, quantified)
 *
 * R348 repaired a failed run, R349 revoked a stale precedent, R350 exposed a write-time
 * screening blind spot and R351 measured relationship-specific interference. arXiv
 * 2608.15008v1 (Harness the Memory) adds the substrate axis: 11 memory substrates across
 * 3 backbones, 4 benchmark suites and 26 metrics show that no substrate dominates. A
 * structural store leads factual QA (M5 on LoCoMo and LongMemEval-S for every model) at
 * 10x-80x the per-query latency of flat retrieval; a sparse flat index wins code
 * generation; distilled strategies win embodied planning; and widening the retrieved
 * breadth k monotonically raises QA score while lowering ALFWorld success below the
 * no-memory baseline for flat retrievers. The measured mechanism is attention
 * displacement: retrieved mass rises while context and cue mass fall, so the same read
 * breadth that surfaces a QA fact crowds out the action-critical context. The paper
 * recommends routing on regime and on history depth instead of assuming one best
 * substrate, and trading read breadth for write depth.
 *
 * ## Mechanism held by this gate
 *
 *   qa            = reported P4/latency tables per model and substrate; winner, margin
 *                   and latency premium computed by arithmetic
 *   agentic       = reported TSR/Pass@1/latency tables; delta versus no-memory baseline
 *                   and cost ratio computed from latency
 *   kSweep        = reported QA monotonicity and ALFWorld endpoints against no-memory
 *   attention     = reported attention mass by region and cue loss across k
 *   scalability   = reported conflict-resolution P4 at 6K versus 262K tokens
 *   routing       = deterministic 8-slot budget replay of the read-breadth trade-off
 *                   over synthetic domain-neutral scenarios
 *
 * Published paper numbers live only in `reference` and never decide a verdict. A fixture
 * whose serialized bytes leak a domain keyword is refused so the layer stays generic.
 */
import { createHash } from 'node:crypto';

export const SUBSTRATE_ROUTING_GATE_SCHEMA = 'microglia.substrate-routing-gate/1';
export const SUBSTRATE_ROUTING_GATE_METRIC = 'substrate-routing@harness@1';

export const SUBSTRATE_IDS = ['M1', 'M2', 'M3', 'M4', 'M5', 'M6', 'M7', 'M8', 'M9', 'M10', 'M11'] as const;
export type SubstrateId = (typeof SUBSTRATE_IDS)[number];

export const SUBSTRATE_FAMILIES: Readonly<Record<SubstrateId, string>> = {
  M1: 'flat',
  M2: 'flat',
  M3: 'text',
  M4: 'structural',
  M5: 'structural',
  M6: 'hierarchical',
  M7: 'refinement',
  M8: 'refinement',
  M9: 'weight',
  M10: 'activation',
  M11: 'activation',
};

export const MODEL_NAMES = ['qwen3-8b', 'qwen3-32b-awq', 'gemma-4-26b-a4b-it'] as const;
export type ModelName = (typeof MODEL_NAMES)[number];

export const QA_COLUMNS = ['loCoMo', 'lmeS', 'lru', 'ttl', 'cr'] as const;
export type QaColumn = (typeof QA_COLUMNS)[number];

export const REGIME_NAMES = ['factualQa', 'sequentialDecision'] as const;
export type RegimeName = (typeof REGIME_NAMES)[number];

export const REGION_NAMES = ['retrieved', 'context'] as const;
export type RegionName = (typeof REGION_NAMES)[number];

export const QA_EXPECTED_ROWS = 29;
export const AGENTIC_EXPECTED_ROWS = 32;
export const SCALING_SUBSTRATES = ['M8', 'M5', 'M10', 'M9'] as const;
export const KS_WE_UBS = ['M7', 'M1', 'M2'] as const;

export type SubstrateRoutingThresholds = {
  readonly minDistinctWinners: number;
  readonly minLeadMargin: number;
  readonly minLatencyRatio: number;
  readonly minAlfDropPp: number;
  readonly minAlertRetrievedOverContext: number;
  readonly minCueLossPct: number;
  readonly minQaOverAlfRetrieved: number;
  readonly minPlanningDeltaPp: number;
  readonly maxPlanningCostRatio: number;
  readonly minCodingDeltaPp: number;
  readonly maxCodingCostRatio: number;
  readonly minHeavyCostRatio: number;
  readonly maxHeavyCostRatio: number;
  readonly minScalabilityGain: number;
  readonly maxFlatScalabilitySpan: number;
  readonly minFlatBcbDeltaPp: number;
  readonly maxFlatBcbCostRatio: number;
  readonly minRoutedSuccessPct: number;
  readonly maxNaiveWideDecisionPct: number;
  readonly maxNaiveNarrowQaPct: number;
};

export type QaRow = {
  readonly model: ModelName;
  readonly substrate: SubstrateId;
  readonly family: string;
  readonly p4: readonly number[];
  readonly e15: number;
};

export type AgenticRow = {
  readonly model: ModelName;
  readonly substrate: 'NoMem' | SubstrateId;
  readonly tsr: number;
  readonly pass1: number;
  readonly alfE15: number;
  readonly bcbE15: number;
};

export type KsRow = {
  readonly substrate: string;
  readonly k1Pct: number;
  readonly k5Pct: number | null;
  readonly k5BelowNoMemory: boolean;
};

export type KsInput = {
  readonly noMemoryPct: number;
  readonly qaMonotoneSubstrates: number;
  readonly qaSubstrateCount: number;
  readonly rows: readonly KsRow[];
};

export type AttentionRegime = {
  readonly context: number;
  readonly retrieved: number;
  readonly cueLossPct: number;
};

export type AttentionInput = {
  readonly qa: AttentionRegime;
  readonly alf: AttentionRegime;
};

export type ScalingRow = {
  readonly substrate: string;
  readonly p4At6k: number;
  readonly p4At262k: number;
};

export type RoutingEntry = {
  readonly id: string;
  readonly region: RegionName;
  readonly score: number;
  readonly essential: boolean;
};

export type RoutingScenario = {
  readonly id: string;
  readonly regime: RegimeName;
  readonly entries: readonly RoutingEntry[];
};

export type RoutingInput = {
  readonly budget: number;
  readonly wideK: number;
  readonly narrowK: number;
  readonly scenarios: readonly RoutingScenario[];
};

export type SubstrateRoutingInput = {
  readonly schema: string;
  readonly metric?: string;
  readonly source: { readonly path: string; readonly sha256: string };
  readonly reference: {
    readonly paper: string;
    readonly note: string;
    readonly reported: Record<string, unknown>;
  };
  readonly thresholds: SubstrateRoutingThresholds;
  readonly qa: readonly QaRow[];
  readonly agentic: readonly AgenticRow[];
  readonly kSweep: KsInput;
  readonly attention: AttentionInput;
  readonly scalability: readonly ScalingRow[];
  readonly routing: RoutingInput;
  readonly notes: readonly string[];
};

export type QaBest = { readonly substrate: SubstrateId; readonly value: number; readonly margin: number };

export type QaReading = {
  readonly best: Record<ModelName, Record<QaColumn, SubstrateId>>;
  readonly distinctWinners: readonly SubstrateId[];
  readonly m5LeadMarginMin: number;
  readonly m5LeadsFactual: boolean;
  readonly latencyRatio: Record<ModelName, number>;
  readonly minLatencyRatio: number;
};

export type AgenticBest = { readonly substrate: string; readonly value: number };

export type AgenticScenarioReading = {
  readonly deltaPp: number;
  readonly costRatio: number;
  readonly pass: boolean;
};

export type HeavyCostReading = {
  readonly substrate: string;
  readonly costRatio: number;
  readonly deltaPp: number;
};

export type AgenticReading = {
  readonly bestAlf: Record<ModelName, AgenticBest>;
  readonly bestBcb: Record<ModelName, AgenticBest>;
  readonly backbone: ModelName;
  readonly qaLocoMoBest: SubstrateId;
  readonly regimeDistinct: boolean;
  readonly refinement: AgenticScenarioReading;
  readonly codingFlat: AgenticScenarioReading;
  readonly flatAboveNoMemAll: boolean;
  readonly heavy: readonly HeavyCostReading[];
  readonly heavyAllNegative: boolean;
  readonly familyFlip: boolean;
  readonly refineSplit: boolean;
};

export type KsReading = {
  readonly m7DropPp: number;
  readonly m7AboveNoMemoryPp: number;
  readonly flatBelowCount: number;
  readonly qaMonotone: boolean;
};

export type AttentionReading = {
  readonly qaShift: number;
  readonly alfShift: number;
  readonly qaOverAlfRetrieved: number;
  readonly minCueLossPct: number;
};

export type ScalingReading = {
  readonly gainMin: number;
  readonly flatSpan: number;
  readonly historyRaises: boolean;
};

export type PolicyReading = {
  readonly successPct: number;
  readonly byRegime: Record<RegimeName, number>;
};

export type RoutingReading = {
  readonly scenarios: number;
  readonly policies: {
    readonly naiveWide: PolicyReading;
    readonly naiveNarrow: PolicyReading;
    readonly routed: PolicyReading;
  };
  readonly routedTable: { readonly factualQa: SubstrateId; readonly sequentialDecision: SubstrateId };
  readonly tableDistinct: boolean;
};

export type SubstrateRoutingReading = {
  readonly qa: QaReading;
  readonly agentic: AgenticReading;
  readonly kSweep: KsReading;
  readonly attention: AttentionReading;
  readonly scalability: ScalingReading;
  readonly routing: RoutingReading;
};

export type SubstrateRoutingVerdict = {
  readonly noSingleSubstrateDominates: boolean;
  readonly structuralLeadsFactualQa: boolean;
  readonly latencyPremiumIsNotFree: boolean;
  readonly regimeWinnersDisagree: boolean;
  readonly refinementWinsEmbodiedPlanning: boolean;
  readonly flatRetrievalWinsCoding: boolean;
  readonly heavySubstratesCostWithoutGain: boolean;
  readonly breadthHelpsQaHurtsDecisions: boolean;
  readonly attentionShiftExplainsSplit: boolean;
  readonly historyDepthRaisesQuality: boolean;
  readonly familyLabelsWeakPredictor: boolean;
  readonly regimeRoutedReadSucceeds: boolean;
  readonly replicationVerified: boolean;
};

export type SubstrateRoutingRecord = {
  readonly schema: string;
  readonly metric: string;
  readonly source: { readonly path: string; readonly sha256: string };
  readonly reading: SubstrateRoutingReading;
  readonly verdict: SubstrateRoutingVerdict;
  readonly reference: SubstrateRoutingInput['reference'];
  readonly dimensions: readonly {
    readonly name: string;
    readonly status: 'comparable' | 'not-comparable';
    readonly reason: string;
  }[];
  readonly notes: readonly string[];
  readonly limitations: readonly string[];
};

export function round4(value: number): number {
  return Math.round(value * 10000) / 10000;
}

export function sha256Hex(bytes: Buffer): string {
  return createHash('sha256').update(bytes).digest('hex');
}

export function ratio4(numerator: number, denominator: number): number {
  return denominator === 0 ? 0 : round4(numerator / denominator);
}

export function ratePct(count: number, of: number): number {
  return of === 0 ? 0 : round4((count / of) * 100);
}

export function percentagePoint(delta: number): number {
  return round4(delta * 100);
}

function qaMap(rows: readonly QaRow[]): Map<string, QaRow> {
  const map = new Map<string, QaRow>();
  for (const row of rows) map.set(`${row.model}/${row.substrate}`, row);
  return map;
}

function agenticMap(rows: readonly AgenticRow[]): Map<string, AgenticRow> {
  const map = new Map<string, AgenticRow>();
  for (const row of rows) map.set(`${row.model}/${row.substrate}`, row);
  return map;
}

function rowOf(map: Map<string, QaRow>, model: ModelName, substrate: SubstrateId): QaRow {
  return map.get(`${model}/${substrate}`) as QaRow;
}

function agenticOf(map: Map<string, AgenticRow>, model: ModelName, substrate: string): AgenticRow {
  return map.get(`${model}/${substrate}`) as AgenticRow;
}

function qaBestIn(rows: readonly QaRow[], model: ModelName, column: QaColumn): QaBest {
  const index = QA_COLUMNS.indexOf(column);
  const values: { substrate: SubstrateId; value: number }[] = [];
  for (const row of rows) {
    if (row.model !== model) continue;
    values.push({ substrate: row.substrate, value: row.p4[index] as number });
  }
  values.sort((a, b) => b.value - a.value || SUBSTRATE_IDS.indexOf(a.substrate) - SUBSTRATE_IDS.indexOf(b.substrate));
  const first = values[0] as { substrate: SubstrateId; value: number };
  const second = values[1] as { substrate: SubstrateId; value: number };
  return { substrate: first.substrate, value: first.value, margin: round4(first.value - second.value) };
}

function agenticBestIn(rows: readonly AgenticRow[], model: ModelName, key: 'tsr' | 'pass1'): AgenticBest {
  const values: { substrate: string; value: number }[] = [];
  for (const row of rows) {
    if (row.model !== model) continue;
    values.push({ substrate: row.substrate, value: row[key] });
  }
  values.sort((a, b) => b.value - a.value || a.substrate.localeCompare(b.substrate));
  const first = values[0] as { substrate: string; value: number };
  return { substrate: first.substrate, value: first.value };
}

export function sortedRetrieved(entries: readonly RoutingEntry[]): RoutingEntry[] {
  return entries
    .filter((entry) => entry.region === 'retrieved')
    .sort((a, b) => b.score - a.score || a.id.localeCompare(b.id));
}

export function sortedContext(entries: readonly RoutingEntry[]): RoutingEntry[] {
  return entries
    .filter((entry) => entry.region === 'context')
    .sort((a, b) => a.id.localeCompare(b.id));
}

export function selectUnderBudget(
  scenario: RoutingScenario,
  k: number,
  budget: number,
): ReadonlySet<string> {
  const retrieved = sortedRetrieved(scenario.entries).slice(0, k);
  const room = Math.max(0, budget - k);
  const context = sortedContext(scenario.entries).slice(0, room);
  return new Set([...retrieved, ...context].map((entry) => entry.id));
}

export function scenarioSucceeds(
  scenario: RoutingScenario,
  selected: ReadonlySet<string>,
): boolean {
  const required = scenario.entries.filter((entry) =>
    scenario.regime === 'factualQa'
      ? entry.region === 'retrieved' && entry.essential
      : entry.region === 'context' && entry.essential,
  );
  return required.every((entry) => selected.has(entry.id));
}

function evaluatePolicy(
  scenarios: readonly RoutingScenario[],
  budget: number,
  kFor: (regime: RegimeName) => number,
): PolicyReading {
  const byRegime: Record<RegimeName, number> = { factualQa: 0, sequentialDecision: 0 };
  const totals: Record<RegimeName, number> = { factualQa: 0, sequentialDecision: 0 };
  const passed: Record<RegimeName, number> = { factualQa: 0, sequentialDecision: 0 };
  for (const scenario of scenarios) {
    totals[scenario.regime] += 1;
    const selected = selectUnderBudget(scenario, kFor(scenario.regime), budget);
    if (scenarioSucceeds(scenario, selected)) passed[scenario.regime] += 1;
  }
  for (const regime of REGIME_NAMES) byRegime[regime] = ratePct(passed[regime], totals[regime]);
  const total = totals.factualQa + totals.sequentialDecision;
  return { successPct: ratePct(passed.factualQa + passed.sequentialDecision, total), byRegime };
}

function attentionShift(regime: AttentionRegime): number {
  return round4(regime.retrieved - regime.context);
}

const THRESHOLD_KEYS: readonly (keyof SubstrateRoutingThresholds)[] = [
  'minDistinctWinners',
  'minLeadMargin',
  'minLatencyRatio',
  'minAlfDropPp',
  'minAlertRetrievedOverContext',
  'minCueLossPct',
  'minQaOverAlfRetrieved',
  'minPlanningDeltaPp',
  'maxPlanningCostRatio',
  'minCodingDeltaPp',
  'maxCodingCostRatio',
  'minHeavyCostRatio',
  'maxHeavyCostRatio',
  'minScalabilityGain',
  'maxFlatScalabilitySpan',
  'minFlatBcbDeltaPp',
  'maxFlatBcbCostRatio',
  'minRoutedSuccessPct',
  'maxNaiveWideDecisionPct',
  'maxNaiveNarrowQaPct',
];

const DOMAIN_WORDS = ['nl2sql', 'text2chart', 'data2chart', 'select * from', 'sql query'];

function isObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function nonEmpty(value: unknown, label: string): string {
  if (typeof value !== 'string' || value.length === 0) {
    throw new RangeError(`${label} must be a non-empty string`);
  }
  return value;
}

function finiteNumber(value: unknown, label: string): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new RangeError(`${label} must be a finite number`);
  }
  return value;
}

function nonNegative(value: unknown, label: string): number {
  const number = finiteNumber(value, label);
  if (number < 0) throw new RangeError(`${label} must be non-negative`);
  return number;
}

function unitInterval(value: unknown, label: string): number {
  const number = finiteNumber(value, label);
  if (number < 0 || number > 1) throw new RangeError(`${label} must be a unit-interval rate`);
  return number;
}

function percent(value: unknown, label: string): number {
  const number = finiteNumber(value, label);
  if (number < 0 || number > 100) throw new RangeError(`${label} must be a percentage`);
  return number;
}

function positiveInt(value: unknown, label: string): number {
  if (typeof value !== 'number' || !Number.isInteger(value) || value <= 0) {
    throw new RangeError(`${label} must be a positive integer`);
  }
  return value;
}

function booleanValue(value: unknown, label: string): boolean {
  if (typeof value !== 'boolean') throw new RangeError(`${label} must be a boolean`);
  return value;
}

function agenticSubstrateAllowed(model: ModelName, substrate: string): boolean {
  if (substrate === 'M10') return false;
  if (model === 'gemma-4-26b-a4b-it' && substrate === 'M9') return false;
  return true;
}

function validateAttentionRegime(value: unknown, label: string): void {
  if (!isObject(value)) throw new RangeError(`${label} must be an object`);
  unitInterval(value['context'], `${label}.context`);
  unitInterval(value['retrieved'], `${label}.retrieved`);
  nonNegative(value['cueLossPct'], `${label}.cueLossPct`);
}

function validateRoutingEntry(entry: unknown, label: string): void {
  if (!isObject(entry)) throw new RangeError(`${label} must be an object`);
  nonEmpty(entry['id'], `${label}.id`);
  const region = nonEmpty(entry['region'], `${label}.region`);
  if (!(REGION_NAMES as readonly string[]).includes(region)) {
    throw new RangeError(`${label}.region must be retrieved or context`);
  }
  nonNegative(entry['score'], `${label}.score`);
  booleanValue(entry['essential'], `${label}.essential`);
}

function validateRouting(routing: unknown): void {
  if (!isObject(routing)) throw new RangeError('routing must be an object');
  const budget = positiveInt(routing['budget'], 'routing.budget');
  const wideK = positiveInt(routing['wideK'], 'routing.wideK');
  const narrowK = positiveInt(routing['narrowK'], 'routing.narrowK');
  if (wideK >= budget) throw new RangeError('routing.wideK must be less than budget');
  if (narrowK >= wideK) throw new RangeError('routing.narrowK must be less than wideK');
  if (!Array.isArray(routing['scenarios']) || routing['scenarios'].length === 0) {
    throw new RangeError('routing.scenarios must be a non-empty array');
  }
  routing['scenarios'].forEach((scenario, index) => {
    if (!isObject(scenario)) throw new RangeError(`scenarios[${index}] must be an object`);
    nonEmpty(scenario['id'], `scenarios[${index}].id`);
    const regime = nonEmpty(scenario['regime'], `scenarios[${index}].regime`);
    if (!(REGIME_NAMES as readonly string[]).includes(regime)) {
      throw new RangeError(`scenarios[${index}].regime is not a known regime`);
    }
    if (!Array.isArray(scenario['entries']) || scenario['entries'].length === 0) {
      throw new RangeError(`scenarios[${index}].entries must be non-empty`);
    }
    scenario['entries'].forEach((entry, entryIndex) => {
      validateRoutingEntry(entry, `scenarios[${index}].entries[${entryIndex}]`);
    });
  });
}

function validateInput(input: SubstrateRoutingInput): void {
  if (!isObject(input) || input.schema !== SUBSTRATE_ROUTING_GATE_SCHEMA) {
    throw new RangeError('schema mismatch');
  }
  if (input.metric !== undefined) nonEmpty(input.metric, 'metric');
  if (!isObject(input.source)) throw new RangeError('source must be an object');
  nonEmpty(input.source.path, 'source.path');
  if (typeof input.source.sha256 !== 'string' || !/^[0-9a-f]{64}$/.test(input.source.sha256)) {
    throw new RangeError('source sha256 must be a sha256 hex digest');
  }
  if (!isObject(input.reference)) throw new RangeError('reference must be an object');
  nonEmpty(input.reference.paper, 'reference.paper');
  nonEmpty(input.reference.note, 'reference.note');
  if (!isObject(input.reference.reported)) {
    throw new RangeError('reference.reported must be an object');
  }
  if (!isObject(input.thresholds)) throw new RangeError('thresholds must be an object');
  for (const key of THRESHOLD_KEYS) nonNegative(input.thresholds[key], `thresholds.${key}`);
  if (!Array.isArray(input.notes)) throw new RangeError('notes must be an array');
  input.notes.forEach((note, index) => nonEmpty(note, `notes[${index}]`));

  if (!Array.isArray(input.qa) || input.qa.length !== QA_EXPECTED_ROWS) {
    throw new RangeError(`qa must have ${QA_EXPECTED_ROWS} rows`);
  }
  const qaSeen = new Set<string>();
  input.qa.forEach((row, index) => {
    if (!isObject(row)) throw new RangeError(`qa[${index}] must be an object`);
    const model = nonEmpty(row.model, `qa[${index}].model`);
    if (!(MODEL_NAMES as readonly string[]).includes(model)) {
      throw new RangeError(`qa[${index}].model is not a known model`);
    }
    const substrate = nonEmpty(row.substrate, `qa[${index}].substrate`);
    if (!(SUBSTRATE_IDS as readonly string[]).includes(substrate)) {
      throw new RangeError(`qa[${index}].substrate is not a known substrate`);
    }
    if (row.family !== SUBSTRATE_FAMILIES[substrate as SubstrateId]) {
      throw new RangeError(`qa[${index}].family must match the substrate family`);
    }
    if (model === 'gemma-4-26b-a4b-it' && substrate === 'M9') {
      throw new RangeError(`qa[${index}] must not carry M9 for the gemma backbone`);
    }
    const key = `${model}/${substrate}`;
    if (qaSeen.has(key)) throw new RangeError(`qa[${index}] duplicates ${key}`);
    qaSeen.add(key);
    if (!Array.isArray(row.p4) || row.p4.length !== QA_COLUMNS.length) {
      throw new RangeError(`qa[${index}].p4 must have ${QA_COLUMNS.length} values`);
    }
    row.p4.forEach((value, pIndex) => unitInterval(value, `qa[${index}].p4[${pIndex}]`));
    nonNegative(row.e15, `qa[${index}].e15`);
  });

  if (!Array.isArray(input.agentic) || input.agentic.length !== AGENTIC_EXPECTED_ROWS) {
    throw new RangeError(`agentic must have ${AGENTIC_EXPECTED_ROWS} rows`);
  }
  const agenticSeen = new Set<string>();
  input.agentic.forEach((row, index) => {
    if (!isObject(row)) throw new RangeError(`agentic[${index}] must be an object`);
    const model = nonEmpty(row.model, `agentic[${index}].model`);
    if (!(MODEL_NAMES as readonly string[]).includes(model)) {
      throw new RangeError(`agentic[${index}].model is not a known model`);
    }
    const substrate = nonEmpty(row.substrate, `agentic[${index}].substrate`);
    if (!(substrate === 'NoMem' || (SUBSTRATE_IDS as readonly string[]).includes(substrate))) {
      throw new RangeError(`agentic[${index}].substrate is not a known substrate`);
    }
    if (substrate !== 'NoMem' && !agenticSubstrateAllowed(model as ModelName, substrate)) {
      throw new RangeError(`agentic[${index}] substrate is excluded for this backbone`);
    }
    const key = `${model}/${substrate}`;
    if (agenticSeen.has(key)) throw new RangeError(`agentic[${index}] duplicates ${key}`);
    agenticSeen.add(key);
    percent(row.tsr, `agentic[${index}].tsr`);
    percent(row.pass1, `agentic[${index}].pass1`);
    nonNegative(row.alfE15, `agentic[${index}].alfE15`);
    nonNegative(row.bcbE15, `agentic[${index}].bcbE15`);
  });

  if (!isObject(input.kSweep)) throw new RangeError('kSweep must be an object');
  nonNegative(input.kSweep.noMemoryPct, 'kSweep.noMemoryPct');
  const monotone = finiteNumber(input.kSweep.qaMonotoneSubstrates, 'kSweep.qaMonotoneSubstrates');
  const substrateCount = positiveInt(input.kSweep.qaSubstrateCount, 'kSweep.qaSubstrateCount');
  if (monotone < 0 || monotone > substrateCount) {
    throw new RangeError('kSweep.qaMonotoneSubstrates must be in [0, qaSubstrateCount]');
  }
  if (!Array.isArray(input.kSweep.rows) || input.kSweep.rows.length !== KS_WE_UBS.length) {
    throw new RangeError(`kSweep.rows must have ${KS_WE_UBS.length} rows`);
  }
  input.kSweep.rows.forEach((row, index) => {
    if (!isObject(row)) throw new RangeError(`kSweep.rows[${index}] must be an object`);
    if (row.substrate !== KS_WE_UBS[index]) {
      throw new RangeError(`kSweep.rows[${index}].substrate must be ${KS_WE_UBS[index]}`);
    }
    nonNegative(row.k1Pct, `kSweep.rows[${index}].k1Pct`);
    if (row.k5Pct !== null) nonNegative(row.k5Pct, `kSweep.rows[${index}].k5Pct`);
    booleanValue(row.k5BelowNoMemory, `kSweep.rows[${index}].k5BelowNoMemory`);
  });

  if (!isObject(input.attention)) throw new RangeError('attention must be an object');
  validateAttentionRegime(input.attention.qa, 'attention.qa');
  validateAttentionRegime(input.attention.alf, 'attention.alf');

  if (!Array.isArray(input.scalability) || input.scalability.length !== SCALING_SUBSTRATES.length) {
    throw new RangeError(`scalability must have ${SCALING_SUBSTRATES.length} rows`);
  }
  input.scalability.forEach((row, index) => {
    if (!isObject(row)) throw new RangeError(`scalability[${index}] must be an object`);
    if (row.substrate !== SCALING_SUBSTRATES[index]) {
      throw new RangeError(`scalability[${index}].substrate must be ${SCALING_SUBSTRATES[index]}`);
    }
    unitInterval(row.p4At6k, `scalability[${index}].p4At6k`);
    unitInterval(row.p4At262k, `scalability[${index}].p4At262k`);
  });

  validateRouting(input.routing);
  const serialized = JSON.stringify(input).toLowerCase();
  for (const word of DOMAIN_WORDS) {
    if (serialized.includes(word)) throw new RangeError(`fixture leaks domain word: ${word}`);
  }
}

export function buildSubstrateRoutingGate(input: SubstrateRoutingInput): SubstrateRoutingRecord {
  validateInput(input);
  const t = input.thresholds;
  const qaMapOf = qaMap(input.qa);
  const agenticMapOf = agenticMap(input.agentic);

  // QA winners per model and column.
  const best = {} as Record<ModelName, Record<QaColumn, SubstrateId>>;
  for (const model of MODEL_NAMES) {
    const perModel = {} as Record<QaColumn, SubstrateId>;
    for (const column of QA_COLUMNS) perModel[column] = qaBestIn(input.qa, model, column).substrate;
    best[model] = perModel;
  }
  const winnerSet = new Set<SubstrateId>();
  for (const model of MODEL_NAMES) {
    for (const column of QA_COLUMNS) winnerSet.add(best[model][column]);
  }
  const distinctWinners = [...winnerSet].sort(
    (a, b) => SUBSTRATE_IDS.indexOf(a) - SUBSTRATE_IDS.indexOf(b),
  );
  const factualBest = (['loCoMo', 'lmeS'] as const).map((column) =>
    MODEL_NAMES.map((model) => qaBestIn(input.qa, model, column)),
  );
  const m5LeadsFactual = factualBest.every((column) =>
    column.every((entry) => entry.substrate === 'M5' && entry.margin >= t.minLeadMargin),
  );
  const m5LeadMarginMin = Math.min(
    ...factualBest.flatMap((column) => column.map((entry) => entry.margin)),
  );
  const latencyRatio = {} as Record<ModelName, number>;
  for (const model of MODEL_NAMES) {
    const m5 = rowOf(qaMapOf, model, 'M5');
    const flatFastest = Math.min(rowOf(qaMapOf, model, 'M1').e15, rowOf(qaMapOf, model, 'M2').e15);
    latencyRatio[model] = ratio4(m5.e15, flatFastest);
  }
  const minLatencyRatio = Math.min(...MODEL_NAMES.map((model) => latencyRatio[model]));
  const qa: QaReading = {
    best,
    distinctWinners,
    m5LeadMarginMin: round4(m5LeadMarginMin),
    m5LeadsFactual,
    latencyRatio,
    minLatencyRatio: round4(minLatencyRatio),
  };

  // Agentic winners per model.
  const bestAlf = {} as Record<ModelName, AgenticBest>;
  const bestBcb = {} as Record<ModelName, AgenticBest>;
  for (const model of MODEL_NAMES) {
    bestAlf[model] = agenticBestIn(input.agentic, model, 'tsr');
    bestBcb[model] = agenticBestIn(input.agentic, model, 'pass1');
  }
  const backbone: ModelName = 'qwen3-32b-awq';
  const qaLocoMoBest = best[backbone].loCoMo;
  const regimeDistinct =
    qaLocoMoBest !== bestAlf[backbone].substrate && qaLocoMoBest !== bestBcb[backbone].substrate;
  const noMemRow = agenticOf(agenticMapOf, backbone, 'NoMem');
  const m7Row = agenticOf(agenticMapOf, backbone, 'M7');
  const m2Row = agenticOf(agenticMapOf, backbone, 'M2');
  const m8Row = agenticOf(agenticMapOf, backbone, 'M8');
  const refinementRaw = {
    deltaPp: round4(m7Row.tsr - noMemRow.tsr),
    costRatio: ratio4(m7Row.alfE15, noMemRow.alfE15),
  };
  const refinement: AgenticScenarioReading = {
    ...refinementRaw,
    pass: refinementRaw.deltaPp >= t.minPlanningDeltaPp && refinementRaw.costRatio <= t.maxPlanningCostRatio,
  };
  const codingRaw = {
    deltaPp: round4(m2Row.pass1 - noMemRow.pass1),
    costRatio: ratio4(m2Row.bcbE15, noMemRow.bcbE15),
  };
  const codingFlat: AgenticScenarioReading = {
    ...codingRaw,
    pass: codingRaw.deltaPp >= t.minCodingDeltaPp && codingRaw.costRatio <= t.maxCodingCostRatio,
  };
  const flatAboveNoMemAll = MODEL_NAMES.every((model) => {
    const mem = agenticOf(agenticMapOf, model, 'NoMem');
    return agenticOf(agenticMapOf, model, 'M2').pass1 > mem.pass1;
  });
  const heavySubstrates = ['M5', 'M9', 'M11'] as const;
  const heavy: HeavyCostReading[] = heavySubstrates.map((substrate) => {
    const row = agenticOf(agenticMapOf, backbone, substrate);
    return {
      substrate,
      costRatio: ratio4(row.bcbE15, noMemRow.bcbE15),
      deltaPp: round4(row.pass1 - noMemRow.pass1),
    };
  });
  const heavyAllNegative = heavy.every((row) => row.deltaPp < 0);
  const m1Agentic = m1Row(agenticMapOf, backbone);
  const familyFlip = m2Row.pass1 > m1Agentic.pass1 && m1Agentic.tsr > m2Row.tsr;
  const refineSplit = m7Row.tsr > m8Row.tsr && m8Row.pass1 < noMemRow.pass1;
  const agentic: AgenticReading = {
    bestAlf,
    bestBcb,
    backbone,
    qaLocoMoBest,
    regimeDistinct,
    refinement,
    codingFlat,
    flatAboveNoMemAll,
    heavy,
    heavyAllNegative,
    familyFlip,
    refineSplit,
  };

  // k sweep.
  const ksRows = input.kSweep.rows;
  const m7Ks = ksRows[0] as KsRow;
  const m7DropPp = round4(m7Ks.k1Pct - (m7Ks.k5Pct as number));
  const m7AboveNoMemoryPp = round4((m7Ks.k5Pct as number) - input.kSweep.noMemoryPct);
  const flatBelowCount = ksRows.filter((row) => row.k5BelowNoMemory).length;
  const qaMonotone =
    input.kSweep.qaMonotoneSubstrates === input.kSweep.qaSubstrateCount &&
    input.kSweep.qaMonotoneSubstrates > 0;
  const kSweep: KsReading = { m7DropPp, m7AboveNoMemoryPp, flatBelowCount, qaMonotone };

  // Attention.
  const attention: AttentionReading = {
    qaShift: attentionShift(input.attention.qa),
    alfShift: attentionShift(input.attention.alf),
    qaOverAlfRetrieved: round4(input.attention.qa.retrieved - input.attention.alf.retrieved),
    minCueLossPct: Math.min(input.attention.qa.cueLossPct, input.attention.alf.cueLossPct),
  };

  // Scalability.
  const gains = input.scalability.slice(0, 3).map((row) => round4(row.p4At262k - row.p4At6k));
  const m9 = input.scalability[3] as ScalingRow;
  const flatSpan = round4(Math.abs(m9.p4At262k - m9.p4At6k));
  const gainMin = Math.min(...gains);
  const scalability: ScalingReading = {
    gainMin,
    flatSpan,
    historyRaises: gainMin >= t.minScalabilityGain && flatSpan <= t.maxFlatScalabilitySpan,
  };

  // Regime-routed read budget demonstration.
  const routing = input.routing;
  const naiveWide = evaluatePolicy(routing.scenarios, routing.budget, () => routing.wideK);
  const naiveNarrow = evaluatePolicy(routing.scenarios, routing.budget, () => routing.narrowK);
  const routed = evaluatePolicy(routing.scenarios, routing.budget, (regime) =>
    regime === 'factualQa' ? routing.wideK : routing.narrowK,
  );
  const routedTable = {
    factualQa: qaLocoMoBest,
    sequentialDecision: bestAlf[backbone].substrate,
  } as { factualQa: SubstrateId; sequentialDecision: SubstrateId };
  const tableDistinct = routedTable.factualQa !== routedTable.sequentialDecision;
  const routingReading: RoutingReading = {
    scenarios: routing.scenarios.length,
    policies: { naiveWide, naiveNarrow, routed },
    routedTable,
    tableDistinct,
  };

  const qaOk = distinctWinners.length >= t.minDistinctWinners;
  const leadOk = m5LeadsFactual;
  const latencyOk = minLatencyRatio >= t.minLatencyRatio;
  const breadthOk =
    qaMonotone &&
    m7DropPp >= t.minAlfDropPp &&
    m7AboveNoMemoryPp > 0 &&
    flatBelowCount >= 2;
  const attentionOk =
    attention.qaShift >= t.minAlertRetrievedOverContext &&
    attention.alfShift >= t.minAlertRetrievedOverContext &&
    attention.minCueLossPct >= t.minCueLossPct &&
    attention.qaOverAlfRetrieved >= t.minQaOverAlfRetrieved;
  const historyOk = scalability.historyRaises;
  const familyOk = familyFlip && refineSplit;
  const heavyOk =
    heavyAllNegative &&
    heavy.every((row) => row.costRatio >= t.minHeavyCostRatio && row.costRatio <= t.maxHeavyCostRatio);
  const routedOk =
    routed.successPct >= t.minRoutedSuccessPct &&
    naiveWide.byRegime.sequentialDecision <= t.maxNaiveWideDecisionPct &&
    naiveNarrow.byRegime.factualQa <= t.maxNaiveNarrowQaPct &&
    naiveWide.byRegime.factualQa >= t.minRoutedSuccessPct &&
    naiveNarrow.byRegime.sequentialDecision >= t.minRoutedSuccessPct &&
    tableDistinct;

  const verdict: SubstrateRoutingVerdict = {
    noSingleSubstrateDominates: qaOk,
    structuralLeadsFactualQa: leadOk,
    latencyPremiumIsNotFree: latencyOk,
    regimeWinnersDisagree: regimeDistinct,
    refinementWinsEmbodiedPlanning: refinement.pass && regimeDistinct === true,
    flatRetrievalWinsCoding: codingFlat.pass && flatAboveNoMemAll,
    heavySubstratesCostWithoutGain: heavyOk,
    breadthHelpsQaHurtsDecisions: breadthOk,
    attentionShiftExplainsSplit: attentionOk,
    historyDepthRaisesQuality: historyOk,
    familyLabelsWeakPredictor: familyOk,
    regimeRoutedReadSucceeds: routedOk,
    replicationVerified: false,
  };
  const coreVerdicts = [
    qaOk,
    leadOk,
    latencyOk,
    regimeDistinct,
    refinement.pass && regimeDistinct,
    codingFlat.pass && flatAboveNoMemAll,
    heavyOk,
    breadthOk,
    attentionOk,
    historyOk,
    familyOk,
    routedOk,
  ];
  const finalVerdict: SubstrateRoutingVerdict = {
    ...verdict,
    replicationVerified: coreVerdicts.every((value) => value),
  };

  return {
    schema: SUBSTRATE_ROUTING_GATE_SCHEMA,
    metric: input.metric ?? SUBSTRATE_ROUTING_GATE_METRIC,
    source: { path: input.source.path, sha256: input.source.sha256 },
    reading: {
      qa,
      agentic,
      kSweep,
      attention,
      scalability,
      routing: routingReading,
    },
    verdict: finalVerdict,
    reference: input.reference,
    dimensions: [
      {
        name: 'substrate routing arithmetic, attention split and budget replay over a committed fixture',
        status: 'comparable',
        reason:
          'QA winners and lead margins, latency premiums, agentic deltas and cost ratios, k-sweep endpoints, attention mass shift, history-depth gains and the 8-slot routing replay are recomputed from committed rows; no model call is made.',
      },
      {
        name: 'the published 2608.15008v1 three-backbone, four-suite, 26-metric grid',
        status: 'not-comparable',
        reason: 'Paper figures are reference only and never decide a local verdict.',
      },
      {
        name: 'the pinned paper-extraction ledger',
        status: 'comparable',
        reason:
          'The source sha256 pins the committed extraction ledger; the gate itself is a zero-call protocol replay, not a new paid dispatch.',
      },
      {
        name: 'a measured substrate routing run on microglia own memory workload',
        status: 'not-comparable',
        reason:
          'The budget replay is synthetic; an on-policy routing run over the real cortex memory layer is a later lane-adapter step.',
      },
    ],
    notes: input.notes,
    limitations: [
      'The routing demonstration is a synthetic 8-slot budget replay and is not a paid on-policy agent run.',
      'Published paper figures are reference only and never decide a verdict.',
      'The paper releases no code (upon acceptance) and reports no token column; latency ratios are computed from its per-query latency table and no price claim is made.',
      'The Gemma backbone omits M9 and all backbones omit M10 from the two agentic suites, as reported; the gate keeps those exclusions as reported.',
      'Substrates are routed by declared regime (factual recall versus sequential decision) only; the paper recommends history-depth routing too, which is represented by the scalability verdict rather than a second router.',
    ],
  };
}

function m1Row(map: Map<string, AgenticRow>, model: ModelName): AgenticRow {
  return agenticOf(map, model, 'M1');
}

export function checkSubstrateRoutingGate(
  record: SubstrateRoutingRecord,
  input: SubstrateRoutingInput,
): void {
  if (record === null || typeof record !== 'object' || record.schema !== input.schema) {
    throw new RangeError('record schema mismatch');
  }
  const expected = buildSubstrateRoutingGate(input);
  if (JSON.stringify(record) !== JSON.stringify(expected)) {
    throw new RangeError('substrate-routing: the record does not recompute from its inputs');
  }
}

export function substrateRoutingGateLines(record: SubstrateRoutingRecord): string[] {
  const r = record.reading;
  const v = record.verdict;
  const status = (value: boolean): string => (value ? 'true' : 'false');
  const modelBest = (model: ModelName): string =>
    `${model}: loCoMo ${r.qa.best[model].loCoMo} lmeS ${r.qa.best[model].lmeS} lru ${r.qa.best[model].lru} ttl ${r.qa.best[model].ttl} cr ${r.qa.best[model].cr}`;
  const policyLine = (name: string, policy: PolicyReading): string =>
    `${name} ${policy.successPct}% (qa ${policy.byRegime.factualQa}% decision ${policy.byRegime.sequentialDecision}%)`;
  return [
    `metric: ${record.metric}`,
    `qa best: ${modelBest('qwen3-8b')} | ${modelBest('qwen3-32b-awq')} | ${modelBest('gemma-4-26b-a4b-it')}`,
    `qa winners: distinct ${r.qa.distinctWinners.length} -> ${r.qa.distinctWinners.join(',')} m5 min margin ${r.qa.m5LeadMarginMin} m5 leads factual ${status(r.qa.m5LeadsFactual)}`,
    `qa latency: m5 over fastest flat ${MODEL_NAMES.map((model) => `${model} ${r.qa.latencyRatio[model]}x`).join(' ')} min ${r.qa.minLatencyRatio}x`,
    `agentic best: alf ${MODEL_NAMES.map((model) => `${model} ${r.agentic.bestAlf[model].substrate} ${r.agentic.bestAlf[model].value}`).join(' ')} | bcb ${MODEL_NAMES.map((model) => `${model} ${r.agentic.bestBcb[model].substrate} ${r.agentic.bestBcb[model].value}`).join(' ')}`,
    `agentic ${r.agentic.backbone}: qa best ${r.agentic.qaLocoMoBest} alf best ${r.agentic.bestAlf[r.agentic.backbone].substrate} bcb best ${r.agentic.bestBcb[r.agentic.backbone].substrate} distinct ${status(r.agentic.regimeDistinct)}`,
    `planning refinement: delta ${r.agentic.refinement.deltaPp}pp cost ${r.agentic.refinement.costRatio}x pass ${status(r.agentic.refinement.pass)}`,
    `coding flat: delta ${r.agentic.codingFlat.deltaPp}pp cost ${r.agentic.codingFlat.costRatio}x pass ${status(r.agentic.codingFlat.pass)} above noMem all ${status(r.agentic.flatAboveNoMemAll)}`,
    `heavy cost: ${r.agentic.heavy.map((row) => `${row.substrate} ${row.costRatio}x delta ${row.deltaPp}pp`).join(' | ')} all negative ${status(r.agentic.heavyAllNegative)}`,
    `family: flip ${status(r.agentic.familyFlip)} refine split ${status(r.agentic.refineSplit)}`,
    `k sweep: m7 drop ${r.kSweep.m7DropPp}pp above noMem ${r.kSweep.m7AboveNoMemoryPp}pp flat below ${r.kSweep.flatBelowCount} qa monotone ${status(r.kSweep.qaMonotone)}`,
    `attention: qa shift ${r.attention.qaShift} alf shift ${r.attention.alfShift} qa over alf retrieved ${r.attention.qaOverAlfRetrieved} cue loss min ${r.attention.minCueLossPct}%`,
    `scalability: min gain ${r.scalability.gainMin} flat span ${r.scalability.flatSpan} history raises ${status(r.scalability.historyRaises)}`,
    `routing: ${r.routing.scenarios} scenarios; ${policyLine('naive wide', r.routing.policies.naiveWide)}; ${policyLine('naive narrow', r.routing.policies.naiveNarrow)}; ${policyLine('routed', r.routing.policies.routed)}; table qa ${r.routing.routedTable.factualQa} decision ${r.routing.routedTable.sequentialDecision} distinct ${status(r.routing.tableDistinct)}`,
    `no single substrate dominates: ${status(v.noSingleSubstrateDominates)}`,
    `structural leads factual qa: ${status(v.structuralLeadsFactualQa)}`,
    `latency premium is not free: ${status(v.latencyPremiumIsNotFree)}`,
    `regime winners disagree: ${status(v.regimeWinnersDisagree)}`,
    `refinement wins embodied planning: ${status(v.refinementWinsEmbodiedPlanning)}`,
    `flat retrieval wins coding: ${status(v.flatRetrievalWinsCoding)}`,
    `heavy substrates cost without gain: ${status(v.heavySubstratesCostWithoutGain)}`,
    `breadth helps qa hurts decisions: ${status(v.breadthHelpsQaHurtsDecisions)}`,
    `attention shift explains split: ${status(v.attentionShiftExplainsSplit)}`,
    `history depth raises quality: ${status(v.historyDepthRaisesQuality)}`,
    `family labels weak predictor: ${status(v.familyLabelsWeakPredictor)}`,
    `regime routed read succeeds: ${status(v.regimeRoutedReadSucceeds)}`,
    `replication verified: ${v.replicationVerified ? 'true' : 'FALSIFIED'}`,
  ];
}
