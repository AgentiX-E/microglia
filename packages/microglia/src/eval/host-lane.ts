/**
 * R474 — the microglia-owned host lane: paired reading through a published host pipeline.
 *
 * The host-side connector fixture used to live in the host repository, which made the host's
 * CI the only place a microglia change could be measured and pinned the pre-release package by
 * commit. The dependency this lane assumes is the other way round: the evaluation fixture lives
 * in this repository, imports the **published** host package from the registry, and resolves
 * microglia from the workspace, so a measurement never waits for a microglia publish and never
 * checks out a host repository.
 *
 * This module holds the arithmetic and the record shape. It deliberately knows nothing about the
 * host package: the connector and the pipeline run in the lane's CLI, this file turns their
 * per-case outcomes into a paired reading and refuses a record whose counts disagree.
 */
import { mcnemarExact } from '../protocol/stats.js';

export const HOST_LANE_SCHEMA = 'microglia.nl2charts-host-lane/1';

/** One case evaluated on both arms: control without memory, memory arm through the connector. */
export type HostLaneCase = {
  readonly id: string;
  readonly controlPassed: boolean;
  readonly memoryPassed: boolean;
  /** Host-owned repair turns the memory arm took after the verifier rejected its first answer. */
  readonly repairs: number;
  /** Repairs whose prompt carried a non-empty recalled block. */
  readonly packs: number;
};

export type HostLanePaired = {
  readonly cases: number;
  readonly controlPassed: number;
  readonly memoryPassed: number;
  readonly helped: number;
  readonly harmed: number;
  readonly deltaPp: number;
  readonly mcnemarP: number;
};

export type HostLaneDependency = {
  readonly host: { readonly name: string; readonly version: string };
  readonly microglia: {
    readonly name: string;
    readonly version: string;
    readonly resolution: 'workspace';
  };
};

export type HostLaneTeaching = {
  readonly cases: number;
  readonly rules: number;
  readonly rule: string;
};

export type HostLaneRecord = {
  readonly schema: typeof HOST_LANE_SCHEMA;
  readonly mode: 'seam' | 'live';
  readonly claim: string;
  readonly dependency: HostLaneDependency;
  readonly teaching: HostLaneTeaching;
  readonly cases: readonly HostLaneCase[];
  readonly paired: HostLanePaired;
  readonly cost: { readonly modelCalls: number; readonly cny: number };
};

export type HostLaneInput = {
  readonly mode: 'seam' | 'live';
  readonly claim: string;
  readonly dependency: HostLaneDependency;
  readonly teaching: HostLaneTeaching;
  readonly cases: readonly HostLaneCase[];
  readonly modelCalls: number;
  readonly cny: number;
};

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

function stableP(value: number): number {
  return Number(value.toPrecision(6));
}

/** Paired counts over cases: both arms see each case, so discordants are helped and harmed. */
export function pairedHostReading(cases: readonly HostLaneCase[]): HostLanePaired {
  let controlPassed = 0;
  let memoryPassed = 0;
  let helped = 0;
  let harmed = 0;
  for (const entry of cases) {
    if (entry.controlPassed) controlPassed += 1;
    if (entry.memoryPassed) memoryPassed += 1;
    if (entry.memoryPassed && !entry.controlPassed) helped += 1;
    if (entry.controlPassed && !entry.memoryPassed) harmed += 1;
  }
  const total = cases.length;
  return {
    cases: total,
    controlPassed,
    memoryPassed,
    helped,
    harmed,
    deltaPp: total === 0 ? 0 : round2(((memoryPassed - controlPassed) / total) * 100),
    mcnemarP: stableP(mcnemarExact(helped, harmed)),
  };
}

/** Why a record cannot be published: empty cases, duplicate ids, or counts that do not add up. */
export function hostLaneProblems(record: HostLaneRecord): readonly string[] {
  const problems: string[] = [];
  if (record.schema !== HOST_LANE_SCHEMA) problems.push(`unknown schema: ${String(record.schema)}`);
  if (record.cases.length === 0) problems.push('the record carries no cases');
  const ids = new Set<string>();
  for (const entry of record.cases) {
    if (ids.has(entry.id)) problems.push(`duplicate case id: ${entry.id}`);
    ids.add(entry.id);
    if (!Number.isInteger(entry.repairs) || entry.repairs < 0) problems.push(`${entry.id}: repairs must be >= 0`);
    if (!Number.isInteger(entry.packs) || entry.packs < 0) problems.push(`${entry.id}: packs must be >= 0`);
    if (entry.packs > entry.repairs) problems.push(`${entry.id}: packs (${entry.packs}) exceed repairs (${entry.repairs})`);
  }
  const paired = record.paired;
  if (paired.cases !== record.cases.length) {
    problems.push(`paired cases ${paired.cases} disagree with ${record.cases.length} rows`);
  }
  const recomputed = pairedHostReading(record.cases);
  if (
    paired.controlPassed !== recomputed.controlPassed
    || paired.memoryPassed !== recomputed.memoryPassed
    || paired.helped !== recomputed.helped
    || paired.harmed !== recomputed.harmed
    || paired.deltaPp !== recomputed.deltaPp
    || paired.mcnemarP !== recomputed.mcnemarP
  ) {
    problems.push('paired counts do not recompute from the cases');
  }
  if (record.teaching.cases < 1 || record.teaching.rules < 1) {
    problems.push('the record names no teaching case or no distilled rule');
  }
  if (record.cost.modelCalls < 0 || record.cost.cny < 0) problems.push('cost cannot be negative');
  return problems;
}

/** Build the record, refusing any input whose arithmetic does not hold. */
export function buildHostLaneRecord(input: HostLaneInput): HostLaneRecord {
  if (input.dependency.microglia.resolution !== 'workspace') {
    throw new Error('the microglia dependency must resolve from the workspace, not a published version');
  }
  if (input.dependency.host.name.trim() === '' || input.dependency.host.version.trim() === '') {
    throw new Error('the record names no published host package version');
  }
  const record: HostLaneRecord = {
    schema: HOST_LANE_SCHEMA,
    mode: input.mode,
    claim: input.claim,
    dependency: input.dependency,
    teaching: input.teaching,
    cases: input.cases,
    paired: pairedHostReading(input.cases),
    cost: { modelCalls: input.modelCalls, cny: input.cny },
  };
  const problems = hostLaneProblems(record);
  if (problems.length > 0) throw new Error(problems.join('; '));
  return record;
}

/** One line CI greps: versions, counts, and the cost, so a drifted reading is a failed grep. */
export function hostLaneLine(record: HostLaneRecord): string {
  const { dependency, paired, cost } = record;
  return (
    `[nl2charts-host-lane] mode=${record.mode} host=${dependency.host.name}@${dependency.host.version}` +
    ` microglia=${dependency.microglia.name}@${dependency.microglia.version}(${dependency.microglia.resolution})` +
    ` cases=${String(paired.cases)} control=${String(paired.controlPassed)}/${String(paired.cases)}` +
    ` memory=${String(paired.memoryPassed)}/${String(paired.cases)} helped=${String(paired.helped)}` +
    ` harmed=${String(paired.harmed)} delta=${paired.deltaPp >= 0 ? '+' : ''}${paired.deltaPp.toFixed(2)}pp` +
    ` p=${String(paired.mcnemarP)} calls=${String(cost.modelCalls)} cny=${cost.cny.toFixed(2)}`
  );
}
