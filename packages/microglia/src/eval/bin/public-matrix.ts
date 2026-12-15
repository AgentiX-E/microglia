/**
 * The public-matrix command: committed artefacts in, one QCRI-complete matrix out.
 *
 *   pnpm eval:public-matrix -- --record poc-public-matrix-r316 --write
 *   pnpm eval:public-matrix -- --check --record poc-public-matrix-r316
 *
 * It projects the three certified sources that already carry Harness-grade metadata:
 * the R315 114-task τ² retail cross-fit (three arms, two folds), the R300 BIRD dev run
 * (800 questions, deepseek-flash, three treatment arms against the no-memory baseline), and the
 * 63 ablation dimensions of the negative-effect replay. Missing lanes are named in `gaps` rather
 * than dropped. `--check` rebuilds the matrix from the source artefacts and refuses a record that
 * does not recompute.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  buildPublicMatrix,
  costLine,
  matrixLines,
  PUBLIC_MATRIX_SCHEMA,
  type ArmInput,
  type ContrastInput,
  type CostLine,
  type DimensionInput,
  type GapInput,
  type MatrixSource,
  type PublicMatrixRecord,
} from '../public-matrix.js';
import { harnessCard, type HarnessCard } from '../harness-card.js';
import { pairedVerdict } from '../paired-verdict.js';
import { detectableDelta } from '../detectable.js';
import { repoRoot, writeJson } from './lib.js';

const RESULT_DIR = process.env['POC_RESULT_DIR'] ?? repoRoot('eval/results');
// Fixtures redirect the three source artefacts without touching the evidence the repository ships;
// the record keeps the canonical repository-relative paths either way.
const SOURCE_ROOT = process.env['POC_MATRIX_SOURCE_ROOT'] ?? '';
const RECORD_NAME = 'poc-public-matrix';
const CROSSFIT_PATH = 'eval/results/poc-crossfit-arms-r315.json';
const BIRD_PATH = 'eval/results/poc-sota-bird-dev-R300-aggregate-screen.json';
const REPLAY_PATH = 'eval/results/negative-effect-replay.json';

const RETAIL_RELEASE = 'v1.0.1';
const CROSSFIT_DISPATCH_COMMAND =
  'gh workflow run host-arms.yml -f task_split=official -f test_tasks=40 -f train_tasks=74 -f trials=4 ' +
  '-f temperature=0 -f memory_layer=cortex -f store_file=eval/stores/r309-retail.json; ' +
  'gh workflow run host-arms.yml -f task_split=official-swapped -f test_tasks=74 -f train_tasks=40 -f trials=4 ' +
  '-f temperature=0 -f memory_layer=cortex; ' +
  'pnpm eval:crossfit-arms -- --fold official=eval/results/history/r315-official-arm- ' +
  '--fold swapped=eval/results/history/r315-swapped-arm- --record poc-crossfit-arms-r315 --write';
const BIRD_COMMAND = 'gh workflow run sota.yml --repo AgentiX-E/microglia -f split=dev -f prereg=R300-aggregate-screen';

type ArmName = 'reference' | 'held' | 'live';

type WaveRow = { readonly id: string; readonly passed_all: boolean };

type CrossfitDoc = {
  readonly schema: string;
  readonly id: string;
  readonly source: readonly Record<ArmName, string>[];
  readonly configuration: {
    readonly model: string | null;
    readonly sampling: { readonly temperature: number | null; readonly seed: number | null } | null;
    readonly memoryLayer: { readonly kind: string; readonly storage: string; readonly admit: number | null } | null;
  };
  readonly folds: readonly {
    readonly label: string;
    readonly arms: Readonly<Record<ArmName, { readonly servedPacks: number; readonly tasks: readonly WaveRow[] }>>;
  }[];
  readonly reading: Readonly<
    Record<
      'knowledge' | 'selection' | 'net',
      {
        readonly deltaPp: number;
        readonly ciLowPp: number;
        readonly ciHighPp: number;
        readonly p: number;
        readonly detectablePp: number;
        readonly verdict: { readonly state: 'BENEFIT' | 'HARM' | 'UNRESOLVED' };
      }
    >
  >;
};

type ArmDoc = {
  readonly model: string;
  readonly metrics: { readonly k?: number; readonly tasks?: number; readonly pass4?: number };
  readonly tau2: {
    readonly tasks: number;
    readonly trials: number;
    readonly cost: { readonly usd: number };
    readonly usage: { readonly calls: number };
    readonly benchmark?: { readonly commit?: string; readonly judge?: string };
  };
};

type BirdDoc = {
  readonly id: string;
  readonly model: string;
  readonly dataset: string;
  readonly dataset_digest: string;
  readonly dataset_pinned: boolean;
  readonly prompt_version: string;
  readonly scored_by: string;
  readonly n: { readonly eval: number };
  readonly calls: number;
  readonly usage: { readonly usd: number };
  readonly config: { readonly split: string; readonly folds: number; readonly seed: number; readonly arms: readonly string[] };
  readonly metrics: { readonly accuracy_without_memory: number };
  readonly arms: readonly {
    readonly arm: string;
    readonly n: number;
    readonly accuracy: number;
    readonly delta_pp: number;
    readonly ci_low_pp: number;
    readonly ci_high_pp: number;
    readonly p_value: number;
    readonly gained: number;
    readonly lost: number;
    readonly mean_pack_ids: number;
  }[];
};

type ReplayDoc = {
  readonly signals: Readonly<Record<string, Readonly<Record<string, { readonly ablated: number; readonly flipped: number }>>>>;
  readonly hypotheses: {
    readonly H6_ablation_dimensions: {
      readonly dimensions: number;
      readonly decisive: number;
      readonly declared_inert: readonly string[];
    };
  };
};

function fail(message: string): never {
  process.stderr.write(`[matrix] ${message}\n`);
  process.exit(1);
}

function asObject(value: unknown, what: string): Record<string, unknown> {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    fail(`${what} is not an object`);
  }
  return value as Record<string, unknown>;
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

function layerText(layer: CrossfitDoc['configuration']['memoryLayer']): string | null {
  if (layer === null) return null;
  const admit = layer.admit === null ? 'none' : String(layer.admit);
  return `${layer.kind}:${layer.storage}:admit=${admit}`;
}

const GAPS: readonly GapInput[] = [
  {
    id: 'gap/longmemeval-s',
    lane: 'LongMemEval-S',
    status: 'not-implemented',
    detail:
      'no reader or lane exists in this repository; adding it requires a LongMemEval-S adapter and a paid dispatch, ' +
      'so it is named here rather than estimated',
  },
  {
    id: 'gap/locomo',
    lane: 'LoCoMo',
    status: 'not-implemented',
    detail: 'no reader or lane exists in this repository; a LoCoMo adapter and paid dispatch are required',
  },
  {
    id: 'gap/judgebench',
    lane: 'JudgeBench',
    status: 'not-implemented',
    detail: 'the judge-calibration lane has no JudgeBench subset; a subset and a paid dispatch are required',
  },
  {
    id: 'gap/rm-bench',
    lane: 'RM-Bench',
    status: 'not-implemented',
    detail: 'no RM-Bench subset adapter exists in this repository; a subset and a paid dispatch are required',
  },
  {
    id: 'gap/swe-bench-pro-v2',
    lane: 'SWE-bench Pro V2',
    status: 'not-implemented',
    detail: 'no SWE-bench Pro V2 harness exists in this repository; a subset and a paid dispatch are required',
  },
  {
    id: 'gap/alfworld-interval',
    lane: 'ALFWorld',
    status: 'interval-missing',
    detail:
      'eval/drivers/alfworld/measured-effects.json records delta_pp, games and p per bank but carries no paired ' +
      'interval or cost; the lane exists, so a re-read of its dispatch artefacts (or a re-run) can make it QCRI-complete',
  },
  {
    id: 'gap/tau2-interactive',
    lane: 'tau2-bench interactive',
    status: 'not-implemented',
    detail:
      'the committed τ² lane runs retail solo at pass^4; the interactive mode has no adapter and no dispatch',
  },
  {
    id: 'gap/bird-full-dev',
    lane: 'BIRD full dev (1,534)',
    status: 'cost-missing',
    detail:
      'poc-sota-bird-dev.json (1,534 questions, deepseek-chat) records paired intervals but no token usage, so its ' +
      'bill is not reconstructible; only the R300 800-question deepseek-flash run with a recorded bill is projected',
  },
];

function tauArmFiles(sources: readonly Record<ArmName, string>[], arm: ArmName, extra: readonly ArmName[] = []): string {
  const names = [arm, ...extra];
  const paths: string[] = [];
  for (const source of sources) {
    for (const name of names) {
      const path = source[name];
      if (!paths.includes(path)) paths.push(path);
    }
  }
  return paths.join(', ');
}

function buildTau(
  cfg: CrossfitDoc,
  docs: Readonly<Record<ArmName, readonly { readonly path: string; readonly doc: ArmDoc }[]>>,
  sources: MatrixSource[],
): { readonly arms: ArmInput[]; readonly contrasts: ContrastInput[]; readonly layer: string | null } {
  const model = cfg.configuration.model;
  if (model === null) fail(`${CROSSFIT_PATH} states no model`);
  const sampling = cfg.configuration.sampling;
  if (sampling === null) fail(`${CROSSFIT_PATH} states no sampling block`);
  const layer = layerText(cfg.configuration.memoryLayer);
  if (layer === null) fail(`${CROSSFIT_PATH} states no memory layer`);
  const samples = cfg.folds.flatMap((fold) => fold.arms.held.tasks);
  const sample = samples.length;

  let commit = '';
  let judge = '';
  let trials = 0;
  let k = 0;
  const stats: Record<ArmName, { passed: number; total: number; usd: number; calls: number }> = {
    reference: { passed: 0, total: 0, usd: 0, calls: 0 },
    held: { passed: 0, total: 0, usd: 0, calls: 0 },
    live: { passed: 0, total: 0, usd: 0, calls: 0 },
  };
  for (const name of ['reference', 'held', 'live'] as const) {
    for (const fold of cfg.folds) {
      const rows = fold.arms[name].tasks;
      stats[name].total += rows.length;
      stats[name].passed += rows.filter((row) => row.passed_all).length;
    }
  }
  for (const name of ['reference', 'held', 'live'] as const) {
    for (const entry of docs[name]) {
      const tau2 = entry.doc.tau2;
      stats[name].usd += tau2.cost.usd;
      stats[name].calls += tau2.usage.calls;
      sources.push({
        path: entry.path,
        cost: costLine(tau2.cost.usd, tau2.usage.calls, tau2.tasks),
      });
      if (entry.doc.model !== model) {
        fail(`'${entry.path}' records model '${entry.doc.model}', which disagrees with the cross-fit's '${model}'`);
      }
      if (name !== 'reference') {
        const benchmark = tau2.benchmark;
        if (benchmark === undefined || typeof benchmark.commit !== 'string' || typeof benchmark.judge !== 'string') {
          fail(`'${entry.path}' carries no tau2.benchmark commit and judge`);
        }
        if (commit === '') commit = benchmark.commit;
        if (commit !== benchmark.commit) fail('the τ² arm documents disagree about the benchmark commit');
        if (judge === '') judge = benchmark.judge;
        if (judge !== benchmark.judge) fail('the τ² arm documents disagree about the judge');
        if (trials === 0) trials = tau2.trials;
        if (trials !== tau2.trials) fail('the τ² arm documents disagree about trials');
        const armK = entry.doc.metrics.k;
        if (typeof armK !== 'number') fail(`'${entry.path}' records no metric k`);
        if (k === 0) k = armK;
        if (k !== armK) fail('the τ² arm documents disagree about k');
      }
    }
  }
  if (commit === '' || judge === '') fail('no memory-side τ² arm states the benchmark commit and judge');

  const cardFor = (memoryLayer: string | null): HarnessCard =>
    harnessCard({
      lane: 'tau2-retail',
      benchmark: 'tau2-bench retail',
      datasetVersion: `${RETAIL_RELEASE}@${commit.slice(0, 12)}`,
      split: 'official+official-swapped (114 tasks)',
      sample,
      arms: ['reference', 'held', 'memory'],
      model,
      promptVersion: `${RETAIL_RELEASE} built-in agent prompt`,
      scorer: { kind: 'tau2-reward', version: commit.slice(0, 12) },
      judge: { model: judge },
      sampling: { temperature: sampling.temperature, seed: sampling.seed, trials, k },
      memoryLayer,
      command: CROSSFIT_DISPATCH_COMMAND,
    });
  const referenceCard = cardFor(null);
  const memoryCard = cardFor(layer);
  const cardOf: Record<ArmName, HarnessCard> = {
    reference: referenceCard,
    held: memoryCard,
    live: memoryCard,
  };
  const nameOf: Record<ArmName, string> = { reference: 'reference', held: 'held', live: 'memory' };
  const accuracy: Record<ArmName, number> = {
    reference: stats.reference.passed / stats.reference.total,
    held: stats.held.passed / stats.held.total,
    live: stats.live.passed / stats.live.total,
  };
  const costOf: Record<ArmName, CostLine> = {
    reference: costLine(stats.reference.usd, stats.reference.calls, stats.reference.total),
    held: costLine(stats.held.usd, stats.held.calls, stats.held.total),
    live: costLine(stats.live.usd, stats.live.calls, stats.live.total),
  };
  const arms: ArmInput[] = (['reference', 'held', 'live'] as const).map((name) => ({
    id: `tau2-crossfit/${nameOf[name]}`,
    lane: 'tau2-retail',
    model,
    arm: nameOf[name],
    metric: 'pass^4',
    accuracy: accuracy[name],
    n: stats[name].total,
    cost: costOf[name],
    card: cardOf[name],
    rawTrajectoryRef: tauArmFiles(cfg.source, name),
  }));
  const contrastDefs = [
    { key: 'knowledge', baseline: 'reference' as const, candidate: 'held' as const, label: 'knowledge (reference -> held)' },
    { key: 'selection', baseline: 'held' as const, candidate: 'live' as const, label: 'selection (held -> memory)' },
    { key: 'net', baseline: 'reference' as const, candidate: 'live' as const, label: 'net (reference -> memory)' },
  ];
  const contrasts: ContrastInput[] = contrastDefs.map((def) => {
    const reading = cfg.reading[def.key as 'knowledge' | 'selection' | 'net'];
    return {
      id: `tau2-crossfit/${def.key}`,
      lane: 'tau2-retail',
      model,
      contrast: def.label,
      metric: 'pass^4',
      baselineArm: nameOf[def.baseline],
      candidateArm: nameOf[def.candidate],
      baselineAccuracy: accuracy[def.baseline],
      candidateAccuracy: accuracy[def.candidate],
      deltaPp: reading.deltaPp,
      ciLowPp: reading.ciLowPp,
      ciHighPp: reading.ciHighPp,
      p: reading.p,
      mdePp: reading.detectablePp,
      verdict: reading.verdict.state,
      cost: costOf[def.candidate],
      card: cardOf[def.candidate],
      rawTrajectoryRef: tauArmFiles(cfg.source, def.candidate, [def.baseline]),
    };
  });
  return { arms, contrasts, layer };
}

function buildBird(raw: unknown, sources: MatrixSource[]): ContrastInput[] {
  const doc = asObject(raw, BIRD_PATH) as unknown as BirdDoc;
  if (doc.id !== 'poc-sota-bird-dev-R300-aggregate-screen' || doc.dataset !== 'BIRD dev') {
    fail(`${BIRD_PATH} is not the R300 BIRD dev record`);
  }
  if (!doc.dataset_pinned) fail(`${BIRD_PATH} does not pin its dataset digest`);
  const sample = doc.n.eval;
  const cost = costLine(doc.usage.usd, doc.calls, sample);
  sources.push({ path: BIRD_PATH, cost });
  const card = harnessCard({
    lane: 'bird-dev',
    benchmark: 'BIRD dev',
    datasetVersion: `${doc.dataset}@${doc.dataset_digest}`,
    split: `dev (${String(doc.config.folds)}-fold cross-fit)`,
    sample,
    arms: doc.config.arms,
    model: doc.model,
    promptVersion: doc.prompt_version,
    scorer: { kind: 'execution', version: doc.scored_by },
    sampling: { temperature: null, seed: doc.config.seed, trials: 1, k: null },
    memoryLayer: 'microglia sota rule store',
    command: BIRD_COMMAND,
  });
  return doc.arms.map((arm) => {
    const discordance = (arm.gained + arm.lost) / arm.n;
    const mdePp = detectableDelta(arm.n, discordance) * 100;
    const verdict = pairedVerdict({
      deltaPp: arm.delta_pp,
      p: arm.p_value,
      paired: arm.n,
      servedPacks: Math.max(1, Math.round(arm.mean_pack_ids * arm.n)),
      detectablePp: mdePp,
      ciHighPp: arm.ci_high_pp,
    }).state;
    return {
      id: `bird-dev/${arm.arm}-vs-none`,
      lane: 'bird-dev',
      model: doc.model,
      contrast: `${arm.arm} vs none`,
      metric: 'EX',
      baselineArm: 'none',
      candidateArm: arm.arm,
      baselineAccuracy: doc.metrics.accuracy_without_memory,
      candidateAccuracy: arm.accuracy,
      deltaPp: arm.delta_pp,
      ciLowPp: arm.ci_low_pp,
      ciHighPp: arm.ci_high_pp,
      p: arm.p_value,
      mdePp,
      verdict,
      cost,
      card,
      rawTrajectoryRef: `${BIRD_PATH}#per_case`,
    };
  });
}

function buildDimensions(raw: unknown): DimensionInput[] {
  const doc = asObject(raw, REPLAY_PATH) as unknown as ReplayDoc;
  const h6 = doc.hypotheses.H6_ablation_dimensions;
  const inert = new Set(h6.declared_inert);
  const dimensions: DimensionInput[] = [];
  for (const gate of Object.keys(doc.signals).sort()) {
    const cells = doc.signals[gate] as NonNullable<ReplayDoc['signals'][string]>;
    const names = Object.keys(cells ?? {}).sort();
    for (const dimension of names) {
      const cell = cells[dimension] as ReplayDoc['signals'][string][string];
      dimensions.push({
        gate,
        dimension,
        ablated: cell.ablated,
        flipped: cell.flipped,
        declaredInert: inert.has(`${gate}/${dimension}`),
      });
    }
  }
  if (dimensions.length !== h6.dimensions) {
    fail(`${REPLAY_PATH}: H6 states ${String(h6.dimensions)} dimensions, the signals carry ${String(dimensions.length)}`);
  }
  const decisive = dimensions.filter((dimension) => dimension.flipped > 0).length;
  if (decisive !== h6.decisive) {
    fail(`${REPLAY_PATH}: H6 states ${String(h6.decisive)} decisive dimensions, the signals show ${String(decisive)}`);
  }
  const seen = new Set(dimensions.map((dimension) => `${dimension.gate}/${dimension.dimension}`));
  for (const id of inert) {
    if (!seen.has(id)) fail(`${REPLAY_PATH}: declared-inert dimension '${id}' is not in the signals`);
  }
  return dimensions;
}

function buildRecord(name: string): PublicMatrixRecord {
  const crossfitRaw = readJson(CROSSFIT_PATH);
  const crossfit = asObject(crossfitRaw, CROSSFIT_PATH) as unknown as CrossfitDoc;
  if (crossfit.schema !== 'microglia.crossfit-arms/1') fail(`${CROSSFIT_PATH} is not a crossfit-arms record`);
  if (!Array.isArray(crossfit.source) || crossfit.source.length !== crossfit.folds.length) {
    fail(`${CROSSFIT_PATH} carries ${String(crossfit.source?.length)} source sets for ${String(crossfit.folds?.length)} folds`);
  }
  const docs: Record<ArmName, { path: string; doc: ArmDoc }[]> = { reference: [], held: [], live: [] };
  for (const source of crossfit.source) {
    for (const name of ['reference', 'held', 'live'] as const) {
      const path = source[name];
      const doc = asObject(readJson(path), path) as unknown as ArmDoc;
      docs[name].push({ path, doc });
    }
  }
  const sources: MatrixSource[] = [];
  const tau = buildTau(crossfit, docs, sources);
  const birdRaw = readJson(BIRD_PATH);
  const birdContrasts = buildBird(birdRaw, sources);
  const replayRaw = readJson(REPLAY_PATH);
  const dimensions = buildDimensions(replayRaw);
  return buildPublicMatrix({
    id: name,
    command:
      'pnpm eval:public-matrix -- --record ' + name + ' --write',
    sources,
    arms: tau.arms,
    contrasts: [...tau.contrasts, ...birdContrasts],
    dimensions,
    gaps: GAPS,
  });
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
      fail(`no reading at ${recordFile}. A check with nothing to check is not a pass: run the matrix, then --write.`);
    }
    const record = asObject(stored, recordFile) as unknown as PublicMatrixRecord;
    if (record.schema !== PUBLIC_MATRIX_SCHEMA) {
      fail(`'${recordFile}' is not a ${PUBLIC_MATRIX_SCHEMA} record`);
    }
    let fresh: PublicMatrixRecord;
    try {
      fresh = buildRecord(name);
    } catch (error) {
      fail((error as Error).message);
    }
    if (JSON.stringify(fresh) !== JSON.stringify(record)) {
      fail('the public matrix does not recompute from its sources: the record or an artefact moved and the other did not');
    }
    process.stdout.write(`[matrix] ${name}: the public matrix recomputes to itself\n`);
    return;
  }

  let record: PublicMatrixRecord;
  try {
    record = buildRecord(name);
  } catch (error) {
    fail((error as Error).message);
  }
  for (const line of matrixLines(record)) process.stdout.write(`${line}\n`);
  if (argv.includes('--write')) {
    await writeJson(name, record);
    process.stdout.write(`[matrix] wrote ${join(RESULT_DIR, `${name}.json`)}\n`);
  }
}

await main();
