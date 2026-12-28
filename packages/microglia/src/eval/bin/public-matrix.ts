/**
 * The public-matrix command: committed artefacts in, one QCRI-complete matrix out.
 *
 *   pnpm eval:public-matrix -- --record poc-public-matrix-r316 --write
 *   pnpm eval:public-matrix -- --check --record poc-public-matrix-r316
 *
 * It projects the four certified sources that already carry Harness-grade metadata:
 * the R315 114-task τ² retail cross-fit (three arms, two folds), the R300 BIRD dev run
 * (800 questions, deepseek-flash, three treatment arms against the no-memory baseline), the R319
 * BIRD full dev run (1,534 questions, deepseek-flash, two baselines with a recorded usage bill),
 * the R186/R188 ALFWorld readings (274 games each, paired bootstrap intervals and dispatch bills),
 * and the 63 ablation dimensions of the negative-effect replay. Missing lanes are named in `gaps`
 * rather than dropped. `--check` rebuilds the matrix from the source artefacts and refuses a record
 * that does not recompute.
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
const BIRD_FULL_PATH = 'eval/results/poc-sota-bird-dev-R319-bird-dev-bill.json';
const REPLAY_PATH = 'eval/results/negative-effect-replay.json';
const ALFWORLD_R186 = 'eval/results/history/alfworld-r186-reading.json';
const ALFWORLD_R188 = 'eval/results/history/alfworld-r188-reading.json';
const ALFWORLD_R323 = 'eval/results/history/alfworld-r323-reading.json';
const ALFWORLD_R426 = 'eval/results/history/alfworld-r426-reading.json';
const ALFWORLD_R427 = 'eval/results/history/alfworld-r427-reading.json';
const ALFWORLD_R429 = 'eval/results/history/alfworld-r429-reading.json';
const ALFWORLD_R430 = 'eval/results/history/alfworld-r430-reading.json';
const ALFWORLD_R434 = 'eval/results/history/alfworld-r434-reading.json';
const ALFWORLD_R436 = 'eval/results/history/alfworld-r436-reading.json';
const ALFWORLD_R437 = 'eval/results/history/alfworld-r437-reading.json';
const ALFWORLD_R438 = 'eval/results/history/alfworld-r438-reading.json';
const ALFWORLD_R439 = 'eval/results/history/alfworld-r439-reading.json';
const ALFWORLD_R440 = 'eval/results/history/alfworld-r440-reading.json';
const ALFWORLD_R441 = 'eval/results/history/alfworld-r441-reading.json';
const ALFWORLD_R442 = 'eval/results/history/alfworld-r442-reading.json';
const ALFWORLD_R443_TAKE = 'eval/results/history/alfworld-r443-take-reading.json';
const ALFWORLD_R443_PLACE = 'eval/results/history/alfworld-r443-place-reading.json';
const ALFWORLD_R443_NAVIGATE = 'eval/results/history/alfworld-r443-navigate-reading.json';
const ALFWORLD_R444_REPRO = 'eval/results/history/alfworld-r444-repro-reading.json';
const ALFWORLD_R444_REFINE = 'eval/results/history/alfworld-r444-refine-reading.json';
const ALFWORLD_R445_LOO_ALTVERB = 'eval/results/history/alfworld-r445-loo-altverb-reading.json';
const ALFWORLD_R445_LOO_VERIFY = 'eval/results/history/alfworld-r445-loo-verify-reading.json';
const ALFWORLD_R445_LOO_FIRSTRECEP = 'eval/results/history/alfworld-r445-loo-firstrecep-reading.json';
const ALFWORLD_R445_LOO_MULTIINST = 'eval/results/history/alfworld-r445-loo-multiinst-reading.json';
const ALFWORLD_R445_WORDONE = 'eval/results/history/alfworld-r445-wordone-reading.json';
const ALFWORLD_R446_GATEKIND = 'eval/results/history/alfworld-r446-gatekind-reading.json';
const ALFWORLD_R446_MINIMAL3 = 'eval/results/history/alfworld-r446-minimal3-reading.json';
const ALFWORLD_R447_KINDFIX = 'eval/results/history/alfworld-r447-kindfix-reading.json';
const ALFWORLD_R447_STATEPAIR = 'eval/results/history/alfworld-r447-statepair-reading.json';
const ALFWORLD_R448_PLAIN = 'eval/results/history/alfworld-r448-plain-reading.json';
const ALFWORLD_R448_GUARD = 'eval/results/history/alfworld-r448-guard-reading.json';
const ALFWORLD_R448_LEDGER = 'eval/results/history/alfworld-r448-ledger-reading.json';
const ALFWORLD_R448_BOTH = 'eval/results/history/alfworld-r448-both-reading.json';
const ALFWORLD_R449_BOUNDARY = 'eval/results/history/alfworld-r449-boundary-reading.json';
const ALFWORLD_R449_CAP60 = 'eval/results/history/alfworld-r449-cap60-reading.json';
const ALFWORLD_R449_BOTH60 = 'eval/results/history/alfworld-r449-bothcap60-reading.json';
const ALFWORLD_R450_BOTH50A = 'eval/results/history/alfworld-r450-both50a-reading.json';
const ALFWORLD_R450_BOTH50B = 'eval/results/history/alfworld-r450-both50b-reading.json';
const ALFWORLD_R450_BOTH60B = 'eval/results/history/alfworld-r450-both60b-reading.json';
const ALFWORLD_R450_PLAIN50D = 'eval/results/history/alfworld-r450-plain50d-reading.json';
const ALFWORLD_R452 = 'eval/results/history/alfworld-r452-reading.json';
const ALFWORLD_R453 = 'eval/results/history/alfworld-r453-reading.json';
const ALFWORLD_R454_POISON = 'eval/results/history/alfworld-r454-poison-reading.json';
const ALFWORLD_R454_POISONCAL = 'eval/results/history/alfworld-r454-poisoncal-reading.json';
const ALFWORLD_R454_CAL = 'eval/results/history/alfworld-r454-cal-reading.json';
const ALFWORLD_R455_WRONG = 'eval/results/history/alfworld-r455-wrongrules-reading.json';
const ALFWORLD_R455_POISON2 = 'eval/results/history/alfworld-r455-poison2-reading.json';
const ALFWORLD_R455_POISON4 = 'eval/results/history/alfworld-r455-poison4-reading.json';
const ALFWORLD_R456_PACKS = 'eval/results/history/alfworld-r456-packs-reading.json';
const ALFWORLD_R457_POISON5 = 'eval/results/history/alfworld-r457-poison5-reading.json';
const ALFWORLD_R457_POISON6 = 'eval/results/history/alfworld-r457-poison6-reading.json';
const ALFWORLD_R457_POISON7 = 'eval/results/history/alfworld-r457-poison7-reading.json';
const ALFWORLD_R458_SEEN4 = 'eval/results/history/alfworld-r458-seen4-reading.json';
const ALFWORLD_R458_UNSEEN3 = 'eval/results/history/alfworld-r458-unseen3-reading.json';
const ALFWORLD_R459_RECALL2 = 'eval/results/history/alfworld-r459-recall2-reading.json';
const ALFWORLD_R460_POISON8 = 'eval/results/history/alfworld-r460-poison8-reading.json';
const ALFWORLD_R460_POISON10 = 'eval/results/history/alfworld-r460-poison10-reading.json';
const ALFWORLD_R460_POISON13 = 'eval/results/history/alfworld-r460-poison13-reading.json';
const ALFWORLD_R461_K3 = 'eval/results/history/alfworld-r461-k3-reading.json';
const ALFWORLD_R461_K4 = 'eval/results/history/alfworld-r461-k4-reading.json';
const ALFWORLD_R462_POISON9 = 'eval/results/history/alfworld-r462-poison9-reading.json';
const ALFWORLD_R462_POISON11 = 'eval/results/history/alfworld-r462-poison11-reading.json';
const ALFWORLD_R462_POISON12 = 'eval/results/history/alfworld-r462-poison12-reading.json';
const ALFWORLD_R462_POISON10REP = 'eval/results/history/alfworld-r462-poison10rep-reading.json';
const ALFWORLD_R463_MINUS6 = 'eval/results/history/alfworld-r463-minus6-reading.json';
const ALFWORLD_R463_MINUS2 = 'eval/results/history/alfworld-r463-minus2-reading.json';
const ALFWORLD_R464_POISON9REP = 'eval/results/history/alfworld-r464-poison9rep-reading.json';
const ALFWORLD_R465_NORETRY50 = 'eval/results/history/alfworld-r465-noretry50-reading.json';
const ALFWORLD_R465_NORETRY40 = 'eval/results/history/alfworld-r465-noretry40-reading.json';
const ALFWORLD_R465_MINUS2_40 = 'eval/results/history/alfworld-r465-minus2-40-reading.json';
const ALFWORLD_R465_SEEN4_40 = 'eval/results/history/alfworld-r465-seen4-40-reading.json';
const ALFWORLD_R465_POISON9_40 = 'eval/results/history/alfworld-r465-poison9-40-reading.json';
const ALFWORLD_R466_NORETRY = 'eval/results/history/alfworld-r466-noretry-reading.json';
const ALFWORLD_R466_MINUS2 = 'eval/results/history/alfworld-r466-minus2-reading.json';
const ALFWORLD_R466_SEVEN = 'eval/results/history/alfworld-r466-seven-reading.json';
const ALFWORLD_R466_HEADTOHEAD = 'eval/results/history/alfworld-r466-headtohead-reading.json';
const ALFWORLD_R467_NORETRY = 'eval/results/history/alfworld-r467-noretry-reading.json';
const ALFWORLD_R467_NOPUT = 'eval/results/history/alfworld-r467-noput-reading.json';
const ALFWORLD_R467_NOSEARCH = 'eval/results/history/alfworld-r467-nosearch-reading.json';
const ALFWORLD_R467_NONAV = 'eval/results/history/alfworld-r467-nonav-reading.json';
const ALFWORLD_R467_HEADTOHEAD = 'eval/results/history/alfworld-r467-headtohead-reading.json';
const ALFWORLD_R468_NONAV = 'eval/results/history/alfworld-r468-nonav-reading.json';
const ALFWORLD_R468_NORETRY = 'eval/results/history/alfworld-r468-noretry-reading.json';
const ALFWORLD_R468_INCUMBENT = 'eval/results/history/alfworld-r468-incumbent-reading.json';
const ALFWORLD_R468_HEADTOHEAD = 'eval/results/history/alfworld-r468-headtohead-reading.json';
const ALFWORLD_R469_SEEN = 'eval/results/history/alfworld-r469-seen-reading.json';
const ALFWORLD_R469_HELDOUT = 'eval/results/history/alfworld-r469-heldout-reading.json';
const ALFWORLD_R469_HEADTOHEAD = 'eval/results/history/alfworld-r469-headtohead-reading.json';
const R426_RECORD = 'poc-public-matrix-r426';
const R427_RECORD = 'poc-public-matrix-r427';
const R429_RECORD = 'poc-public-matrix-r429';
const R430_RECORD = 'poc-public-matrix-r430';
const R434_RECORD = 'poc-public-matrix-r434';
const R436_RECORD = 'poc-public-matrix-r436';
const R437_RECORD = 'poc-public-matrix-r437';
const R438_RECORD = 'poc-public-matrix-r438';
const R439_RECORD = 'poc-public-matrix-r439';
const R440_RECORD = 'poc-public-matrix-r440';
const R441_RECORD = 'poc-public-matrix-r441';
const R442_RECORD = 'poc-public-matrix-r442';
const R443_RECORD = 'poc-public-matrix-r443';
const R444_RECORD = 'poc-public-matrix-r444';
const R445_RECORD = 'poc-public-matrix-r445';
const R446_RECORD = 'poc-public-matrix-r446';
const R447_RECORD = 'poc-public-matrix-r447';
const R448_RECORD = 'poc-public-matrix-r448';
const R449_RECORD = 'poc-public-matrix-r449';
const R450_RECORD = 'poc-public-matrix-r450';
const R452_RECORD = 'poc-public-matrix-r452';
const R453_RECORD = 'poc-public-matrix-r453';
const R454_RECORD = 'poc-public-matrix-r454';
const R455_RECORD = 'poc-public-matrix-r455';
const R456_RECORD = 'poc-public-matrix-r456';
const R457_RECORD = 'poc-public-matrix-r457';
const R458_RECORD = 'poc-public-matrix-r458';
const R459_RECORD = 'poc-public-matrix-r459';
const R460_RECORD = 'poc-public-matrix-r460';
const R461_RECORD = 'poc-public-matrix-r461';
const R462_RECORD = 'poc-public-matrix-r462';
const R463_RECORD = 'poc-public-matrix-r463';
const R464_RECORD = 'poc-public-matrix-r464';
const R465_RECORD = 'poc-public-matrix-r465';
const R466_RECORD = 'poc-public-matrix-r466';
const R467_RECORD = 'poc-public-matrix-r467';
const R468_RECORD = 'poc-public-matrix-r468';
const R469_RECORD = 'poc-public-matrix-r469';
const R324_RECORD = 'poc-public-matrix-r324';
const R381_RECORD = 'poc-public-matrix-r381';

const RETAIL_RELEASE = 'v1.0.1';
const CROSSFIT_DISPATCH_COMMAND =
  'gh workflow run host-arms.yml -f task_split=official -f test_tasks=40 -f train_tasks=74 -f trials=4 ' +
  '-f temperature=0 -f memory_layer=cortex -f store_file=eval/stores/r309-retail.json; ' +
  'gh workflow run host-arms.yml -f task_split=official-swapped -f test_tasks=74 -f train_tasks=40 -f trials=4 ' +
  '-f temperature=0 -f memory_layer=cortex; ' +
  'pnpm eval:crossfit-arms -- --fold official=eval/results/history/r315-official-arm- ' +
  '--fold swapped=eval/results/history/r315-swapped-arm- --record poc-crossfit-arms-r315 --write';
const BIRD_COMMAND = 'gh workflow run sota.yml --repo AgentiX-E/microglia -f split=dev -f prereg=R300-aggregate-screen';
const BIRD_FULL_COMMAND =
  'gh workflow run sota.yml --repo AgentiX-E/microglia -f split=dev -f prereg=R319-bird-dev-bill ' +
  '-f deadline_min=200 -f ceiling_calls=12000';
const ALFWORLD_COMMAND =
  'gh workflow run alfworld.yml -f split=eval_in_distribution -f split_games=140; ' +
  'gh workflow run alfworld.yml -f split=eval_out_of_distribution -f split_games=134; ' +
  'python3 eval/drivers/alfworld/aggregate.py (R186 reading-r186.json, R188 reading-r188.json)';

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

type AlfReading = {
  readonly model?: string;
  readonly treatment: string;
  readonly control: string;
  readonly games: number;
  readonly wins: Readonly<Record<string, number>>;
  readonly rate: Readonly<Record<string, number>>;
  readonly paired: {
    readonly delta: number;
    readonly ci_low: number;
    readonly ci_high: number;
    readonly p_two_sided: number;
    readonly seed: number;
  };
  readonly mde: number;
  readonly discordant: { readonly total: number; readonly treatment_only: number; readonly control_only: number };
};

type AlfDoc = {
  readonly bill: { readonly usd: number; readonly calls: number };
  readonly readings: readonly AlfReading[];
};

type AlfEntry = {
  readonly path: string;
  readonly cost: CostLine;
  readonly model: string;
  readonly sample: number;
  readonly readings: readonly AlfReading[];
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

function finiteNum(value: unknown, what: string): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) fail(`${what} must be a finite number`);
  return value;
}

function positiveInt(value: unknown, what: string): number {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 1) {
    fail(`${what} must be a positive integer`);
  }
  return value;
}

function wholeNumber(value: unknown, what: string): number {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 0) {
    fail(`${what} must be a non-negative integer`);
  }
  return value;
}

/** A fraction as percentage points, four decimals, the unit every contrast row reports. */
function pp(fraction: number): number {
  return Math.round(fraction * 1000000) / 10000;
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
    id: 'gap/tau2-interactive',
    lane: 'tau2-bench interactive',
    status: 'not-implemented',
    detail:
      'the committed τ² lane runs retail solo at pass^4; the interactive mode has no adapter and no dispatch',
  },
];

function textField(value: unknown, what: string): string {
  if (typeof value !== 'string' || value.trim() === '') fail(`${what} must be a non-empty string`);
  return value.trim();
}

type LaneArmDescriptor = {
  readonly id: string;
  readonly path: string;
  readonly schema: 'microglia.memory-lane-dispatch/1' | 'microglia.lane-dispatch/1';
  readonly lane: string;
  readonly benchmark: string;
  readonly arm: string;
  readonly metric: string;
  readonly promptVersion: string;
  readonly scorer: { readonly kind: string; readonly version: string };
  readonly judge: boolean;
  readonly memoryLayer: string | null;
  readonly command: string;
};

/**
 * The six lane rows R381 projects into the public matrix.
 *
 * Each row comes from a committed dispatch record whose fixture bytes, prompt hashes and replies
 * are already replayable offline; the card states the excerpt split and the excerpt sample size so
 * a reader cannot mistake a six-question reading for a leaderboard cell. The four judge and agent
 * lanes carry the empty-memory baseline arm R381 dispatched; the two memory lanes carry the
 * measured arm `eval/manifests/memory-lane-defaults.json` binds.
 */
const LANE_ARMS: readonly LaneArmDescriptor[] = [
  {
    id: 'longmemeval-s:cortex-notes-session-stem-time',
    path: 'eval/results/poc-memory-lane-session-stem-time-lme-r380.json',
    schema: 'microglia.memory-lane-dispatch/1',
    lane: 'longmemeval-s',
    benchmark: 'LongMemEval-S',
    arm: 'cortex-notes-session-stem-time',
    metric: 'llm-judge-accuracy',
    promptVersion: 'memory-lane-prompt/longmemeval-s/plain/v1',
    scorer: { kind: 'judge', version: 'longmemeval-judge-port/1' },
    judge: true,
    memoryLayer: 'cortex:SqliteStorage:notes-only',
    command:
      'gh workflow run memory-lanes.yml -f lane=longmemeval-s -f judge=true ' +
      '-f memory_layer=cortex-notes-session-stem-time -f record=poc-memory-lane-session-stem-time-lme-r380',
  },
  {
    id: 'locomo10:cortex-notes-stem-window-concise-time',
    path: 'eval/results/poc-memory-lane-window-concise-time-locomo-r380.json',
    schema: 'microglia.memory-lane-dispatch/1',
    lane: 'locomo10',
    benchmark: 'LoCoMo',
    arm: 'cortex-notes-stem-window-concise-time',
    metric: 'official-f1-threshold-accuracy',
    promptVersion: 'memory-lane-prompt/locomo10/concise/v1',
    scorer: { kind: 'deterministic', version: 'locomo-official-f1/1' },
    judge: false,
    memoryLayer: 'cortex:SqliteStorage:notes-only',
    command:
      'gh workflow run memory-lanes.yml -f lane=locomo10 ' +
      '-f memory_layer=cortex-notes-stem-window-concise-time -f record=poc-memory-lane-window-concise-time-locomo-r380',
  },
  {
    id: 'judgebench:no-memory-baseline',
    path: 'eval/results/poc-lane-dispatch-judgebench-r381.json',
    schema: 'microglia.lane-dispatch/1',
    lane: 'judgebench',
    benchmark: 'JudgeBench',
    arm: 'no-memory-baseline',
    metric: 'pair-accuracy',
    promptVersion: 'judgebench-prompt/1',
    scorer: { kind: 'official-pair-label', version: 'judgebench-metrics/1' },
    judge: false,
    memoryLayer: null,
    command: 'gh workflow run lane-dispatch.yml -f lane=judgebench -f record=poc-lane-dispatch-judgebench-r381',
  },
  {
    id: 'rm-bench:no-memory-baseline',
    path: 'eval/results/poc-lane-dispatch-rm-bench-r381.json',
    schema: 'microglia.lane-dispatch/1',
    lane: 'rm-bench',
    benchmark: 'RM-Bench',
    arm: 'no-memory-baseline',
    metric: 'pairwise-cell-accuracy',
    promptVersion: 'rm-bench-prompt/1',
    scorer: { kind: 'official-pairwise-matrix', version: 'rm-bench-3x3/1' },
    judge: false,
    memoryLayer: null,
    command: 'gh workflow run lane-dispatch.yml -f lane=rm-bench -f record=poc-lane-dispatch-rm-bench-r381',
  },
  {
    id: 'swe-bench-pro-v2:no-memory-baseline',
    path: 'eval/results/poc-lane-dispatch-swe-bench-pro-v2-r381.json',
    schema: 'microglia.lane-dispatch/1',
    lane: 'swe-bench-pro-v2',
    benchmark: 'SWE-bench Pro V2',
    arm: 'no-memory-baseline',
    metric: 'structural-precheck-accuracy',
    promptVersion: 'swe-bench-pro-v2-prompt/1',
    scorer: { kind: 'structural-precheck', version: 'swe-bench-pro-v2-precheck/1' },
    judge: false,
    memoryLayer: null,
    command:
      'gh workflow run lane-dispatch.yml -f lane=swe-bench-pro-v2 ' +
      '-f record=poc-lane-dispatch-swe-bench-pro-v2-r381',
  },
  {
    id: 'tau2-interactive:no-memory-baseline',
    path: 'eval/results/poc-lane-dispatch-tau2-interactive-r381.json',
    schema: 'microglia.lane-dispatch/1',
    lane: 'tau2-interactive',
    benchmark: 'tau2-bench interactive',
    arm: 'no-memory-baseline',
    metric: 'action-precheck-accuracy',
    promptVersion: 'tau2-interactive-prompt/1',
    scorer: { kind: 'structural-precheck', version: 'tau2-action-check/1' },
    judge: false,
    memoryLayer: null,
    command:
      'gh workflow run lane-dispatch.yml -f lane=tau2-interactive ' +
      '-f record=poc-lane-dispatch-tau2-interactive-r381',
  },
];

/**
 * Turn one committed lane dispatch record into an arm row, or refuse it by name.
 *
 * A record that did not finish its plan under its ceiling cannot become a matrix row: an incomplete
 * run's accuracy would be a number about the stop rather than about the lane.
 */
function buildLaneArm(desc: LaneArmDescriptor, sources: MatrixSource[]): ArmInput {
  const doc = asObject(readJson(desc.path), desc.path);
  if (doc['schema'] !== desc.schema) fail(`${desc.path} is not a ${desc.schema} record`);
  if (doc['lane'] !== desc.lane) {
    fail(`${desc.path} names lane '${String(doc['lane'])}', not '${desc.lane}'`);
  }
  if (doc['arm'] !== desc.arm) {
    fail(`${desc.path} names arm '${String(doc['arm'])}', not '${desc.arm}'`);
  }
  const model = textField(doc['model'], `${desc.path}: model`);
  if (desc.judge ? doc['judge'] !== true : doc['judge'] === true) {
    fail(`${desc.path}: judge must be ${desc.judge ? 'true' : 'false'}`);
  }
  const fixture = asObject(doc['fixture'], `${desc.path}: fixture`);
  const datasetVersion = textField(fixture['sha256'], `${desc.path}: fixture.sha256`);
  const tasks = positiveInt(fixture['tasks'], `${desc.path}: fixture.tasks`);
  const planned = positiveInt(doc['planned'], `${desc.path}: planned`);
  if (planned > tasks) fail(`${desc.path}: planned ${String(planned)} exceeds fixture tasks ${String(tasks)}`);
  const dispatched = positiveInt(doc['dispatched'], `${desc.path}: dispatched`);
  if (dispatched !== planned) {
    fail(`${desc.path}: dispatched ${String(dispatched)} of planned ${String(planned)}`);
  }
  const verdicts = asObject(doc['verdicts'], `${desc.path}: verdicts`);
  if (verdicts['planComplete'] !== true || verdicts['ceilingRespected'] !== true) {
    fail(`${desc.path}: the lane run did not complete under its ceiling`);
  }
  const totals = asObject(doc['totals'], `${desc.path}: totals`);
  const accuracy = finiteNum(totals['accuracy'], `${desc.path}: totals.accuracy`);
  if (accuracy < 0 || accuracy > 1) fail(`${desc.path}: totals.accuracy must be a fraction in [0, 1]`);
  const usd = finiteNum(totals['usd'], `${desc.path}: totals.usd`);
  if (usd < 0) fail(`${desc.path}: totals.usd must be non-negative`);
  const cny = finiteNum(totals['cny'], `${desc.path}: totals.cny`);
  if (cny < 0) fail(`${desc.path}: totals.cny must be non-negative`);
  const calls = wholeNumber(totals['calls'], `${desc.path}: totals.calls`);
  const cost: CostLine = { usd, cny, calls, tasks: planned };
  sources.push({ path: desc.path, cost });
  const card = harnessCard({
    lane: desc.lane,
    benchmark: desc.benchmark,
    datasetVersion,
    split: 'fixture-excerpt',
    sample: planned,
    arms: [desc.arm],
    model,
    promptVersion: desc.promptVersion,
    scorer: desc.scorer,
    ...(desc.judge ? { judge: { model, promptVersion: 'longmemeval-judge-prompt/1' } } : {}),
    sampling: { temperature: 0, seed: null, trials: 1, k: null },
    memoryLayer: desc.memoryLayer,
    command: desc.command,
  });
  return {
    id: desc.id,
    lane: desc.lane,
    model,
    arm: desc.arm,
    metric: desc.metric,
    accuracy,
    n: planned,
    cost,
    card,
    rawTrajectoryRef: desc.path,
  };
}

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

function buildBirdFull(raw: unknown, sources: MatrixSource[]): ContrastInput[] {
  const doc = asObject(raw, BIRD_FULL_PATH) as unknown as BirdDoc;
  if (doc.id !== 'poc-sota-bird-dev-R319-bird-dev-bill' || doc.dataset !== 'BIRD dev') {
    fail(`${BIRD_FULL_PATH} is not the R319 BIRD full dev record`);
  }
  if (!doc.dataset_pinned) fail(`${BIRD_FULL_PATH} does not pin its dataset digest`);
  if (doc.config.split !== 'dev') fail(`${BIRD_FULL_PATH} is not the dev split`);
  if (doc.n.eval !== 1534) fail(`${BIRD_FULL_PATH} evaluates ${String(doc.n.eval)} questions, not the full 1,534 dev`);
  if (typeof doc.usage !== 'object' || doc.usage === null) {
    fail(`${BIRD_FULL_PATH} carries no usage block, so its bill is not reconstructible`);
  }
  const usd = finiteNum((doc.usage as { usd?: unknown }).usd, `${BIRD_FULL_PATH}: usage.usd`);
  if (usd <= 0) fail(`${BIRD_FULL_PATH}: usage.usd must be positive`);
  const calls = wholeNumber(doc.calls, `${BIRD_FULL_PATH}: calls`);
  const sample = doc.n.eval;
  const cost = costLine(usd, calls, sample);
  sources.push({ path: BIRD_FULL_PATH, cost });
  const card = harnessCard({
    lane: 'bird-dev',
    benchmark: 'BIRD dev',
    datasetVersion: `${doc.dataset}@${doc.dataset_digest}`,
    split: `dev (${String(doc.config.folds)}-fold cross-fit, full learning)`,
    sample,
    arms: doc.config.arms,
    model: doc.model,
    promptVersion: doc.prompt_version,
    scorer: { kind: 'execution', version: doc.scored_by },
    sampling: { temperature: null, seed: doc.config.seed, trials: 1, k: null },
    memoryLayer: 'microglia sota rule store',
    command: BIRD_FULL_COMMAND,
  });
  const rows = Array.isArray(doc.arms) ? doc.arms.filter((row) => row.arm === 'full') : [];
  if (rows.length !== 1) fail(`${BIRD_FULL_PATH} must carry exactly one 'full' arm row`);
  const arm = rows[0] as BirdDoc['arms'][number];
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
  return [
    {
      id: 'bird-dev-full/full-vs-none',
      lane: 'bird-dev',
      model: doc.model,
      contrast: 'full vs none',
      metric: 'EX',
      baselineArm: 'none',
      candidateArm: 'full',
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
      rawTrajectoryRef: `${BIRD_FULL_PATH}#per_case`,
    },
  ];
}

const ALFWORLD_REQUIRED: Readonly<Record<string, readonly string[]>> = {
  [ALFWORLD_R186]: ['always-in@kind+anyline->none@anyline', 'always-in@kind+anyline->always-in@anyline'],
  [ALFWORLD_R188]: ['always-in@turn->always-in@turnplacebo'],
  [ALFWORLD_R323]: ['always-in@kind+anyline->none@anyline'],
  [ALFWORLD_R426]: ['always-in@anyline->none@anyline'],
  [ALFWORLD_R427]: ['always-in@anyline->none@anyline'],
  [ALFWORLD_R429]: ['always-in@anyline->none@anyline'],
  [ALFWORLD_R430]: ['retrieved@k1+kind+anyline->none@anyline'],
  [ALFWORLD_R434]: [
    'packs@cortex-bm25+anyline->none@anyline',
    'retrieved@k1+kind+anyline->none@anyline',
    'packs@cortex-bm25+anyline->retrieved@k1+kind+anyline',
  ],
  [ALFWORLD_R436]: ['always-in@anyline->none@anyline'],
  [ALFWORLD_R437]: ['always-in@anyline->none@anyline'],
  [ALFWORLD_R438]: ['always-in@anyline->none@anyline'],
  [ALFWORLD_R439]: ['always-in@anyline->none@anyline'],
  [ALFWORLD_R440]: ['always-in@anyline->none@anyline'],
  [ALFWORLD_R441]: ['always-in@anyline->none@anyline'],
  [ALFWORLD_R442]: ['always-in@anyline->none@anyline'],
  [ALFWORLD_R443_TAKE]: ['always-in@anyline->none@anyline'],
  [ALFWORLD_R443_PLACE]: ['always-in@anyline->none@anyline'],
  [ALFWORLD_R443_NAVIGATE]: ['always-in@anyline->none@anyline'],
  [ALFWORLD_R444_REPRO]: ['always-in@anyline->none@anyline'],
  [ALFWORLD_R444_REFINE]: ['always-in@anyline->none@anyline'],
  [ALFWORLD_R445_LOO_ALTVERB]: ['always-in@anyline->none@anyline'],
  [ALFWORLD_R445_LOO_VERIFY]: ['always-in@anyline->none@anyline'],
  [ALFWORLD_R445_LOO_FIRSTRECEP]: ['always-in@anyline->none@anyline'],
  [ALFWORLD_R445_LOO_MULTIINST]: ['always-in@anyline->none@anyline'],
  [ALFWORLD_R445_WORDONE]: ['always-in@anyline->none@anyline'],
  [ALFWORLD_R446_GATEKIND]: ['always-in@kind+anyline->none@anyline'],
  [ALFWORLD_R446_MINIMAL3]: ['always-in@anyline->none@anyline'],
  [ALFWORLD_R447_KINDFIX]: ['always-in@kind+anyline->none@anyline'],
  [ALFWORLD_R447_STATEPAIR]: ['always-in@anyline+guard+ledger->none@anyline+guard+ledger'],
  [ALFWORLD_R448_PLAIN]: ['always-in@anyline->none@anyline'],
  [ALFWORLD_R448_GUARD]: ['always-in@anyline+guard->none@anyline+guard'],
  [ALFWORLD_R448_LEDGER]: ['always-in@anyline+ledger->none@anyline+ledger'],
  [ALFWORLD_R448_BOTH]: ['always-in@anyline+guard+ledger->none@anyline+guard+ledger'],
  [ALFWORLD_R449_BOUNDARY]: ['always-in@anyline->none@anyline'],
  [ALFWORLD_R449_CAP60]: ['always-in@anyline->none@anyline'],
  [ALFWORLD_R449_BOTH60]: ['always-in@anyline+guard+ledger->none@anyline+guard+ledger'],
  [ALFWORLD_R450_BOTH50A]: ['always-in@anyline+guard+ledger->none@anyline+guard+ledger'],
  [ALFWORLD_R450_BOTH50B]: ['always-in@anyline+guard+ledger->none@anyline+guard+ledger'],
  [ALFWORLD_R450_BOTH60B]: ['always-in@anyline+guard+ledger->none@anyline+guard+ledger'],
  [ALFWORLD_R450_PLAIN50D]: ['always-in@anyline->none@anyline'],
  [ALFWORLD_R452]: [
    'always-in@anyline->none@anyline',
    'always-in@anyline->sham@anyline',
    'sham@anyline->none@anyline',
  ],
  [ALFWORLD_R453]: [
    'always-in@anyline->none@anyline',
    'filler@anyline->none@anyline',
    'always-in@anyline->filler@anyline',
  ],
  [ALFWORLD_R454_POISON]: ['always-in@anyline->none@anyline'],
  [ALFWORLD_R454_POISONCAL]: ['always-in@anyline->none@anyline'],
  [ALFWORLD_R454_CAL]: ['always-in@anyline->none@anyline'],
  [ALFWORLD_R455_WRONG]: ['always-in@anyline->none@anyline'],
  [ALFWORLD_R455_POISON2]: ['always-in@anyline->none@anyline'],
  [ALFWORLD_R455_POISON4]: ['always-in@anyline->none@anyline'],
  [ALFWORLD_R456_PACKS]: [
    'packs@cortex-bm25+anyline->none@anyline',
    'always-in@anyline->none@anyline',
    'packs@cortex-bm25+anyline->always-in@anyline',
  ],
  [ALFWORLD_R457_POISON5]: ['always-in@anyline->none@anyline'],
  [ALFWORLD_R457_POISON6]: ['always-in@anyline->none@anyline'],
  [ALFWORLD_R457_POISON7]: ['always-in@anyline->none@anyline'],
  [ALFWORLD_R458_SEEN4]: ['always-in@anyline->none@anyline'],
  [ALFWORLD_R458_UNSEEN3]: ['always-in@anyline->none@anyline'],
  [ALFWORLD_R459_RECALL2]: [
    'packs@cortex-bm25-k2+anyline->none@anyline',
    'always-in@anyline->none@anyline',
    'packs@cortex-bm25-k2+anyline->always-in@anyline',
  ],
  [ALFWORLD_R460_POISON8]: ['always-in@anyline->none@anyline'],
  [ALFWORLD_R460_POISON10]: ['always-in@anyline->none@anyline'],
  [ALFWORLD_R460_POISON13]: ['always-in@anyline->none@anyline'],
  [ALFWORLD_R461_K3]: [
    'packs@cortex-bm25-k3+anyline->none@anyline',
    'always-in@anyline->none@anyline',
    'packs@cortex-bm25-k3+anyline->always-in@anyline',
  ],
  [ALFWORLD_R461_K4]: [
    'packs@cortex-bm25-k4+anyline->none@anyline',
    'always-in@anyline->none@anyline',
    'packs@cortex-bm25-k4+anyline->always-in@anyline',
  ],
  [ALFWORLD_R462_POISON9]: ['always-in@anyline->none@anyline'],
  [ALFWORLD_R462_POISON11]: ['always-in@anyline->none@anyline'],
  [ALFWORLD_R462_POISON12]: ['always-in@anyline->none@anyline'],
  [ALFWORLD_R462_POISON10REP]: ['always-in@anyline->none@anyline'],
  [ALFWORLD_R463_MINUS6]: ['always-in@anyline->none@anyline'],
  [ALFWORLD_R463_MINUS2]: ['always-in@anyline->none@anyline'],
  [ALFWORLD_R464_POISON9REP]: ['always-in@anyline->none@anyline'],
  [ALFWORLD_R465_NORETRY50]: ['always-in@anyline->none@anyline'],
  [ALFWORLD_R465_NORETRY40]: ['always-in@anyline->none@anyline'],
  [ALFWORLD_R465_MINUS2_40]: ['always-in@anyline->none@anyline'],
  [ALFWORLD_R465_SEEN4_40]: ['always-in@anyline->none@anyline'],
  [ALFWORLD_R465_POISON9_40]: ['always-in@anyline->none@anyline'],
  [ALFWORLD_R466_NORETRY]: ['always-in@anyline->none@anyline'],
  [ALFWORLD_R466_MINUS2]: ['always-in@anyline->none@anyline'],
  [ALFWORLD_R466_SEVEN]: ['always-in@anyline->none@anyline'],
  [ALFWORLD_R466_HEADTOHEAD]: [
    'always-in@noretry->always-in@seven',
    'always-in@noretry->always-in@minus2',
    'always-in@minus2->always-in@seven',
  ],
  [ALFWORLD_R467_NORETRY]: ['always-in@anyline->none@anyline'],
  [ALFWORLD_R467_NOPUT]: ['always-in@anyline->none@anyline'],
  [ALFWORLD_R467_NOSEARCH]: ['always-in@anyline->none@anyline'],
  [ALFWORLD_R467_NONAV]: ['always-in@anyline->none@anyline'],
  [ALFWORLD_R467_HEADTOHEAD]: [
    'always-in@noretry->always-in@noput',
    'always-in@noretry->always-in@nosearch',
    'always-in@noretry->always-in@nonav',
  ],
  [ALFWORLD_R468_NONAV]: ['always-in@anyline->none@anyline'],
  [ALFWORLD_R468_NORETRY]: ['always-in@anyline->none@anyline'],
  [ALFWORLD_R468_INCUMBENT]: ['always-in@anyline->none@anyline'],
  [ALFWORLD_R468_HEADTOHEAD]: [
    'always-in@nonav->always-in@incumbent',
    'always-in@noretry->always-in@incumbent',
    'always-in@nonav->always-in@noretry',
  ],
  [ALFWORLD_R469_SEEN]: ['always-in@anyline->none@anyline'],
  [ALFWORLD_R469_HELDOUT]: ['always-in@anyline->none@anyline'],
  [ALFWORLD_R469_HEADTOHEAD]: ['always-in@trainbank->always-in@nonav'],
};

const ALFWORLD_PRO_COMMAND =
  'gh workflow run alfworld.yml -f split=eval_in_distribution -f split_games=140 -f backbone=deepseek-v4-pro; ' +
  'gh workflow run alfworld.yml -f split=eval_out_of_distribution -f split_games=134 -f backbone=deepseek-v4-pro; ' +
  'python3 eval/drivers/alfworld/aggregate.py (R323 reading-r323.json)';

const ALFWORLD_R426_COMMAND =
  "gh workflow run alfworld.yml -f sweep=true -f arms='[\"none\",\"always-in\"]' " +
  '-f rules=eval/drivers/alfworld/banks/bank-44754440122.json -f parser=any-line; ' +
  'python3 eval/drivers/alfworld/aggregate.py (R426 reading-r426.json)';

// R427 repeats the R426 sweep on the second backbone with the same bank; the command carries the
// backbone and the off-peak hold, so a reader can reproduce the run rather than a paraphrase of it.
const ALFWORLD_R427_COMMAND =
  "gh workflow run alfworld.yml -f sweep=true -f arms='[\"none\",\"always-in\"]' " +
  '-f rules=eval/drivers/alfworld/banks/bank-44754440122.json -f parser=any-line -f backbone=deepseek-v4-pro ' +
  "-f not_before=10:00; python3 eval/drivers/alfworld/aggregate.py (R427 reading-r427.json)";

// The readings whose sweep covered one corpus section (134 held-out games) instead of both; each is
// its own sample and no two-section entry may share its denominator.
// R429 is the bank distilled from deepseek-v4-pro's own 140-game training pass and scored on the
// same 134 held-out games; the command carries the chain, the training size, the backbone and the
// off-peak hold, so the whole round is reproducible from the record.
const ALFWORLD_R429_COMMAND =
  "gh workflow run alfworld.yml -f train=140 -f chain=true -f arms='[\"none\",\"always-in\"]' " +
  '-f parser=any-line -f backbone=deepseek-v4-pro -f not_before=10:00; ' +
  'python3 eval/drivers/alfworld/aggregate.py (R429 reading-r429.json)';

// R430 is the episodic bank: the winning transcripts themselves, retrieved per game by the kind gate and
// the lexical anchor, scored on the same 134 held-out games on deepseek-flash; the command carries the
// bank, the retrieval budget, the gate and the channel.
const ALFWORLD_R430_COMMAND =
  "gh workflow run alfworld.yml -f sweep=true -f arms='[\"none\",\"retrieved\"]' " +
  '-f rules=eval/drivers/alfworld/banks/bank-experience-51799345180.json -f top_k=1 -f gate_kind=true ' +
  '-f parser=any-line -f split=eval_out_of_distribution -f split_games=134; ' +
  'python3 eval/drivers/alfworld/aggregate.py (R430 reading-r430.json)';

// R434 adds the cortex BM25 retriever replayed from its per-game fixture (R432): the same bank, the same
// renderer and the same channel, with the retrieved pair run beside the R430 anchor in one dispatch.
const ALFWORLD_R434_COMMAND =
  "gh workflow run alfworld.yml -f sweep=true -f arms='[\"none\",\"retrieved\",\"packs\"]' " +
  '-f rules=eval/drivers/alfworld/banks/bank-experience-51799345180.json ' +
  '-f packs=eval/drivers/alfworld/packs-cortex-51815599059.json -f top_k=1 -f gate_kind=true ' +
  '-f parser=any-line -f split=eval_out_of_distribution -f split_games=134; ' +
  'python3 eval/drivers/alfworld/aggregate.py (R434 reading-r434.json)';

// R436 re-distils the R430 pass's already-paid slices (`bank_only` + `train_run_ids`, no new training
// game) into a compact rule bank and pairs it with its own control on the same 134 held-out games.
const ALFWORLD_R436_COMMAND =
  "gh workflow run alfworld.yml -f train=140 -f bank_only=true -f train_run_ids=51799345180 " +
  "-f chain=true -f arms='[\"none\",\"always-in\"]' -f parser=any-line; " +
  'python3 eval/drivers/alfworld/aggregate.py (R436 reading-r436.json)';

// R437 drives a second flash training pass on the same 140 games, unions its slices with the retained
// 51799345180 slices (distinct `train-<run>-<shard>.json` names) and distils one compact bank.
const ALFWORLD_R437_COMMAND =
  "gh workflow run alfworld.yml -f train=140 -f train_run_ids=51799345180 " +
  "-f chain=true -f arms='[\"none\",\"always-in\"]' -f parser=any-line; " +
  'python3 eval/drivers/alfworld/aggregate.py (R437 reading-r437.json)';

// R438 is a standalone sweep of the single-rule ablation: R437's union bank minus its fourth entry (the
// `move <object> to <location>` fallback), paired with its own control on the same 134 held-out games.
const ALFWORLD_R438_COMMAND =
  "gh workflow run alfworld.yml -f sweep=true -f arms='[\"none\",\"always-in\"]' " +
  '-f rules=eval/drivers/alfworld/banks/bank-51885712602-no-move.json -f parser=any-line ' +
  '-f split=eval_out_of_distribution -f split_games=134; ' +
  'python3 eval/drivers/alfworld/aggregate.py (R438 reading-r438.json)';

// R439 is the one-rule confirmation of R438: R437's union bank entry 4 alone (the `move <object> to
// <location>` fallback, 361 rendered characters), paired with its own control on the same 134 held-out games.
const ALFWORLD_R439_COMMAND =
  "gh workflow run alfworld.yml -f sweep=true -f arms='[\"none\",\"always-in\"]' " +
  '-f rules=eval/drivers/alfworld/banks/bank-51885712602-move-only.json -f parser=any-line ' +
  '-f split=eval_out_of_distribution -f split_games=134; ' +
  'python3 eval/drivers/alfworld/aggregate.py (R439 reading-r439.json)';

// R440 is the failure contrast: ExpeL's compare_existing_rules critique over 56 kind-matched success/failure
// pairs from the two paid training passes, banked and swept beside its own control on the same 134 games.
const ALFWORLD_R440_COMMAND =
  'gh workflow run alfworld.yml -f train=140 -f bank_only=true -f train_run_ids=51799345180,51885712602 ' +
  "-f chain=true -f distill_mode=contrast -f arms='[\"none\",\"always-in\"]' -f parser=any-line; " +
  'python3 eval/drivers/alfworld/aggregate.py (R440 reading-r440.json)';

// R441 is the seeded refinement: R437's six-rule union bank loaded as EXISTING RULES for ExpeL's compare
// critique over the 14 puttwo failures, written as one bank and swept beside its own control on the same
// 134 held-out games.
const ALFWORLD_R441_COMMAND =
  'gh workflow run alfworld.yml -f train=140 -f bank_only=true -f train_run_ids=51799345180,51885712602 ' +
  '-f chain=true -f distill_mode=contrast+kinds=puttwo+seed=eval/drivers/alfworld/banks/bank-51885712602.json ' +
  "-f arms='[\"none\",\"always-in\"]' -f parser=any-line; " +
  'python3 eval/drivers/alfworld/aggregate.py (R441 reading-r441.json)';

// R442 is the vote-budget ablation: R441's eighteen seeded rules culled to the six highest-vote entries
// (1,699 rendered characters), a standalone sweep beside its own control on the same 134 held-out games.
const ALFWORLD_R442_COMMAND =
  "gh workflow run alfworld.yml -f sweep=true -f arms='[\"none\",\"always-in\"]' " +
  '-f rules=eval/drivers/alfworld/banks/bank-51920731165-top6.json -f parser=any-line ' +
  '-f split=eval_out_of_distribution -f split_games=134; ' +
  'python3 eval/drivers/alfworld/aggregate.py (R442 reading-r442.json)';

// R443 is the restore ablation: R442's six highest-vote rules plus one task-phase slice of the twelve
// dropped rules (take, place or navigate), each a standalone sweep beside its own control.
const ALFWORLD_R443_TAKE_COMMAND =
  "gh workflow run alfworld.yml -f sweep=true -f arms='[\"none\",\"always-in\"]' " +
  '-f rules=eval/drivers/alfworld/banks/bank-51920731165-restore-take.json -f parser=any-line ' +
  '-f split=eval_out_of_distribution -f split_games=134; ' +
  'python3 eval/drivers/alfworld/aggregate.py (R443 reading-r443-take.json)';

const ALFWORLD_R443_PLACE_COMMAND =
  "gh workflow run alfworld.yml -f sweep=true -f arms='[\"none\",\"always-in\"]' " +
  '-f rules=eval/drivers/alfworld/banks/bank-51920731165-restore-place.json -f parser=any-line ' +
  '-f split=eval_out_of_distribution -f split_games=134; ' +
  'python3 eval/drivers/alfworld/aggregate.py (R443 reading-r443-place.json)';

const ALFWORLD_R443_NAVIGATE_COMMAND =
  "gh workflow run alfworld.yml -f sweep=true -f arms='[\"none\",\"always-in\"]' " +
  '-f rules=eval/drivers/alfworld/banks/bank-51920731165-restore-navigate.json -f parser=any-line ' +
  '-f split=eval_out_of_distribution -f split_games=134; ' +
  'python3 eval/drivers/alfworld/aggregate.py (R443 reading-r443-navigate.json)';

// R444 is the reproduction of the seven-rule navigate bank beside its own control, and the puttwo contrast
// refinement that seeded ExpeL's compare prompt on that bank (14 failure pairs, 11 entries, 3,147 chars).
const ALFWORLD_R444_REPRO_COMMAND =
  "gh workflow run alfworld.yml -f sweep=true -f arms='[\"none\",\"always-in\"]' " +
  '-f rules=eval/drivers/alfworld/banks/bank-51920731165-restore-navigate.json -f parser=any-line ' +
  '-f split=eval_out_of_distribution -f split_games=134; ' +
  'python3 eval/drivers/alfworld/aggregate.py (R444 reading-r444-repro.json)';

const ALFWORLD_R444_REFINE_COMMAND =
  'gh workflow run alfworld.yml -f train=140 -f bank_only=true -f train_run_ids=51799345180,51885712602 ' +
  '-f chain=true -f distill_mode=contrast+kinds=puttwo+seed=eval/drivers/alfworld/banks/bank-51920731165-restore-navigate.json ' +
  "-f arms='[\"none\",\"always-in\"]' -f parser=any-line; " +
  'python3 eval/drivers/alfworld/aggregate.py (R444 reading-r444-refine.json)';

const ALFWORLD_R445_LOO_ALTVERB_COMMAND =
  "gh workflow run alfworld.yml -f sweep=true -f arms='[\"none\",\"always-in\"]' " +
  '-f rules=eval/drivers/alfworld/banks/bank-51952004169-loo-altverb.json -f parser=any-line ' +
  '-f split=eval_out_of_distribution -f split_games=134; ' +
  'python3 eval/drivers/alfworld/aggregate.py (R445 reading-r445-loo-altverb.json)';

const ALFWORLD_R445_LOO_VERIFY_COMMAND =
  "gh workflow run alfworld.yml -f sweep=true -f arms='[\"none\",\"always-in\"]' " +
  '-f rules=eval/drivers/alfworld/banks/bank-51952004169-loo-verify.json -f parser=any-line ' +
  '-f split=eval_out_of_distribution -f split_games=134; ' +
  'python3 eval/drivers/alfworld/aggregate.py (R445 reading-r445-loo-verify.json)';

const ALFWORLD_R445_LOO_FIRSTRECEP_COMMAND =
  "gh workflow run alfworld.yml -f sweep=true -f arms='[\"none\",\"always-in\"]' " +
  '-f rules=eval/drivers/alfworld/banks/bank-51952004169-loo-firstrecep.json -f parser=any-line ' +
  '-f split=eval_out_of_distribution -f split_games=134; ' +
  'python3 eval/drivers/alfworld/aggregate.py (R445 reading-r445-loo-firstrecep.json)';

const ALFWORLD_R445_LOO_MULTIINST_COMMAND =
  "gh workflow run alfworld.yml -f sweep=true -f arms='[\"none\",\"always-in\"]' " +
  '-f rules=eval/drivers/alfworld/banks/bank-51952004169-loo-multiinst.json -f parser=any-line ' +
  '-f split=eval_out_of_distribution -f split_games=134; ' +
  'python3 eval/drivers/alfworld/aggregate.py (R445 reading-r445-loo-multiinst.json)';

const ALFWORLD_R445_WORDONE_COMMAND =
  "gh workflow run alfworld.yml -f sweep=true -f arms='[\"none\",\"always-in\"]' " +
  '-f rules=eval/drivers/alfworld/banks/bank-51952004169-wordone.json -f parser=any-line ' +
  '-f split=eval_out_of_distribution -f split_games=134; ' +
  'python3 eval/drivers/alfworld/aggregate.py (R445 reading-r445-wordone.json)';

// R446 is the seven-rule navigate bank read shorter per game: entries 1, 4 and 5 tagged and the kind gate
// on, or the three placement-and-budget rules alone.
const ALFWORLD_R446_GATEKIND_COMMAND =
  "gh workflow run alfworld.yml -f sweep=true -f arms='[\"none\",\"always-in\"]' " +
  '-f rules=eval/drivers/alfworld/banks/bank-51920731165-navigate-gatekind.json -f parser=any-line ' +
  '-f gate_kind=true -f split=eval_out_of_distribution -f split_games=134; ' +
  'python3 eval/drivers/alfworld/aggregate.py (R446 reading-r446-gatekind.json)';

const ALFWORLD_R446_MINIMAL3_COMMAND =
  "gh workflow run alfworld.yml -f sweep=true -f arms='[\"none\",\"always-in\"]' " +
  '-f rules=eval/drivers/alfworld/banks/bank-51920731165-minimal3.json -f parser=any-line ' +
  '-f split=eval_out_of_distribution -f split_games=134; ' +
  'python3 eval/drivers/alfworld/aggregate.py (R446 reading-r446-minimal3.json)';

// R447 is the corrected kind boundary (only the two tool rules tagged) and the state-conditioned repair
// (R191's guard and ledger on both arms of the seven-rule frontier bank's sweep).
const ALFWORLD_R447_KINDFIX_COMMAND =
  "gh workflow run alfworld.yml -f sweep=true -f arms='[\"none\",\"always-in\"]' " +
  '-f rules=eval/drivers/alfworld/banks/bank-51920731165-navigate-kindfix.json -f parser=any-line ' +
  '-f gate_kind=true -f split=eval_out_of_distribution -f split_games=134; ' +
  'python3 eval/drivers/alfworld/aggregate.py (R447 reading-r447-kindfix.json)';

const ALFWORLD_R447_STATEPAIR_COMMAND =
  "gh workflow run alfworld.yml -f sweep=true -f arms='[\"none\",\"always-in\"]' " +
  '-f rules=eval/drivers/alfworld/banks/bank-51920731165-restore-navigate.json -f parser=any-line ' +
  '-f guard_commandless=true -f state_ledger=true -f split=eval_out_of_distribution -f split_games=134; ' +
  'python3 eval/drivers/alfworld/aggregate.py (R447 reading-r447-statepair.json)';

// R448 is the 2x4 attribution grid: the seven-rule navigate bank read at four answer-side repair levels
// (plain, guard only, ledger only, both flags), each sweep paired against its own `none` control.
const ALFWORLD_R448_PLAIN_COMMAND =
  "gh workflow run alfworld.yml -f sweep=true -f arms='[\"none\",\"always-in\"]' " +
  '-f rules=eval/drivers/alfworld/banks/bank-51920731165-restore-navigate.json -f parser=any-line ' +
  '-f split=eval_out_of_distribution -f split_games=134; ' +
  'python3 eval/drivers/alfworld/aggregate.py (R448 reading-r448-plain.json)';

const ALFWORLD_R448_GUARD_COMMAND =
  "gh workflow run alfworld.yml -f sweep=true -f arms='[\"none\",\"always-in\"]' " +
  '-f rules=eval/drivers/alfworld/banks/bank-51920731165-restore-navigate.json -f parser=any-line ' +
  '-f guard_commandless=true -f split=eval_out_of_distribution -f split_games=134; ' +
  'python3 eval/drivers/alfworld/aggregate.py (R448 reading-r448-guard.json)';

const ALFWORLD_R448_LEDGER_COMMAND =
  "gh workflow run alfworld.yml -f sweep=true -f arms='[\"none\",\"always-in\"]' " +
  '-f rules=eval/drivers/alfworld/banks/bank-51920731165-restore-navigate.json -f parser=any-line ' +
  '-f state_ledger=true -f split=eval_out_of_distribution -f split_games=134; ' +
  'python3 eval/drivers/alfworld/aggregate.py (R448 reading-r448-ledger.json)';

const ALFWORLD_R448_BOTH_COMMAND =
  "gh workflow run alfworld.yml -f sweep=true -f arms='[\"none\",\"always-in\"]' " +
  '-f rules=eval/drivers/alfworld/banks/bank-51920731165-restore-navigate.json -f parser=any-line ' +
  '-f guard_commandless=true -f state_ledger=true -f split=eval_out_of_distribution -f split_games=134; ' +
  'python3 eval/drivers/alfworld/aggregate.py (R448 reading-r448-both.json)';

// R449 is the boundary-aware rewrite of the seven navigate rules (each rule verbatim plus one
// [Boundary: ...; risk: ...; recovery: ...] clause, 3,217 rendered characters), and the cap-60
// diagnostic: the same seven-rule bank read at max_steps=60 with and without the optional repair.
const ALFWORLD_R449_BOUNDARY_COMMAND =
  "gh workflow run alfworld.yml -f sweep=true -f arms='[\"none\",\"always-in\"]' " +
  '-f rules=eval/drivers/alfworld/banks/bank-51920731165-navigate-boundary.json -f parser=any-line ' +
  '-f split=eval_out_of_distribution -f split_games=134; ' +
  'python3 eval/drivers/alfworld/aggregate.py (R449 reading-r449-boundary.json)';

const ALFWORLD_R449_CAP60_COMMAND =
  "gh workflow run alfworld.yml -f sweep=true -f arms='[\"none\",\"always-in\"]' " +
  '-f rules=eval/drivers/alfworld/banks/bank-51920731165-restore-navigate.json -f parser=any-line ' +
  '-f max_steps=60 -f split=eval_out_of_distribution -f split_games=134; ' +
  'python3 eval/drivers/alfworld/aggregate.py (R449 reading-r449-cap60.json)';

const ALFWORLD_R449_BOTH60_COMMAND =
  "gh workflow run alfworld.yml -f sweep=true -f arms='[\"none\",\"always-in\"]' " +
  '-f rules=eval/drivers/alfworld/banks/bank-51920731165-restore-navigate.json -f parser=any-line ' +
  '-f guard_commandless=true -f state_ledger=true -f max_steps=60 ' +
  '-f split=eval_out_of_distribution -f split_games=134; ' +
  'python3 eval/drivers/alfworld/aggregate.py (R449 reading-r449-bothcap60.json)';

// R450 repeats the two frontier cells to bound their draws: the repaired cell twice at cap 50, once at
// cap 60, and the plain cell once more at cap 50. Same bank and flags as R449, new draws only.
const ALFWORLD_R450_BOTH50A_COMMAND =
  "gh workflow run alfworld.yml -f sweep=true -f arms='[\"none\",\"always-in\"]' " +
  '-f rules=eval/drivers/alfworld/banks/bank-51920731165-restore-navigate.json -f parser=any-line ' +
  '-f guard_commandless=true -f state_ledger=true ' +
  '-f split=eval_out_of_distribution -f split_games=134; ' +
  'python3 eval/drivers/alfworld/aggregate.py (R450 reading-r450-both50a.json)';

const ALFWORLD_R450_BOTH50B_COMMAND =
  "gh workflow run alfworld.yml -f sweep=true -f arms='[\"none\",\"always-in\"]' " +
  '-f rules=eval/drivers/alfworld/banks/bank-51920731165-restore-navigate.json -f parser=any-line ' +
  '-f guard_commandless=true -f state_ledger=true ' +
  '-f split=eval_out_of_distribution -f split_games=134; ' +
  'python3 eval/drivers/alfworld/aggregate.py (R450 reading-r450-both50b.json)';

const ALFWORLD_R450_BOTH60B_COMMAND =
  "gh workflow run alfworld.yml -f sweep=true -f arms='[\"none\",\"always-in\"]' " +
  '-f rules=eval/drivers/alfworld/banks/bank-51920731165-restore-navigate.json -f parser=any-line ' +
  '-f guard_commandless=true -f state_ledger=true -f max_steps=60 ' +
  '-f split=eval_out_of_distribution -f split_games=134; ' +
  'python3 eval/drivers/alfworld/aggregate.py (R450 reading-r450-both60b.json)';

const ALFWORLD_R450_PLAIN50D_COMMAND =
  "gh workflow run alfworld.yml -f sweep=true -f arms='[\"none\",\"always-in\"]' " +
  '-f rules=eval/drivers/alfworld/banks/bank-51920731165-restore-navigate.json -f parser=any-line ' +
  '-f split=eval_out_of_distribution -f split_games=134; ' +
  'python3 eval/drivers/alfworld/aggregate.py (R450 reading-r450-plain50d.json)';

// R452 puts a permuted-rule placebo beside the seven-rule navigate bank and its control in one dispatch:
// the same seven entries, the same 1,962 characters, word order broken.
const ALFWORLD_R452_COMMAND =
  "gh workflow run alfworld.yml -f sweep=true -f arms='[\"none\",\"sham\",\"always-in\"]' " +
  '-f rules=eval/drivers/alfworld/banks/bank-51920731165-restore-navigate.json -f parser=any-line ' +
  '-f split=eval_out_of_distribution -f split_games=134; ' +
  'python3 eval/drivers/alfworld/aggregate.py (R452 reading-r452.json)';

// R453 puts a shape-matched, zero-task-word filler beside the seven-rule navigate bank and its control:
// the same seven entries, the same 1,962 characters, every word replaced by a task-agnostic one.
const ALFWORLD_R453_COMMAND =
  "gh workflow run alfworld.yml -f sweep=true -f arms='[\"none\",\"filler\",\"always-in\"]' " +
  '-f rules=eval/drivers/alfworld/banks/bank-51920731165-restore-navigate.json -f parser=any-line ' +
  '-f split=eval_out_of_distribution -f split_games=134; ' +
  'python3 eval/drivers/alfworld/aggregate.py (R453 reading-r453.json)';

// R454 puts one wrong rule inside the seven-rule navigate bank, the same bank under a hint-calibration
// preamble, and the preamble alone beside the bank: three two-arm sweeps on three banks.
const ALFWORLD_R454_POISON_COMMAND =
  "gh workflow run alfworld.yml -f sweep=true -f arms='[\"none\",\"always-in\"]' " +
  '-f rules=eval/drivers/alfworld/banks/bank-51920731165-navigate-poison.json -f parser=any-line ' +
  '-f split=eval_out_of_distribution -f split_games=134; ' +
  'python3 eval/drivers/alfworld/aggregate.py (R454 poison reading-r454-poison.json)';
const ALFWORLD_R454_POISONCAL_COMMAND =
  "gh workflow run alfworld.yml -f sweep=true -f arms='[\"none\",\"always-in\"]' " +
  '-f rules=eval/drivers/alfworld/banks/bank-51920731165-navigate-poison-calibrated.json -f parser=any-line ' +
  '-f split=eval_out_of_distribution -f split_games=134; ' +
  'python3 eval/drivers/alfworld/aggregate.py (R454 poison-calibrated reading-r454-poisoncal.json)';
const ALFWORLD_R454_CAL_COMMAND =
  "gh workflow run alfworld.yml -f sweep=true -f arms='[\"none\",\"always-in\"]' " +
  '-f rules=eval/drivers/alfworld/banks/bank-51920731165-navigate-calibrated.json -f parser=any-line ' +
  '-f split=eval_out_of_distribution -f split_games=134; ' +
  'python3 eval/drivers/alfworld/aggregate.py (R454 calibrated-clean reading-r454-cal.json)';

// R455 reads a wholly wrong on-task block at the clean block's exact length, and appends two and four wrong
// rules to the untouched seven: three two-arm sweeps on three banks.
const ALFWORLD_R455_WRONG_COMMAND =
  "gh workflow run alfworld.yml -f sweep=true -f arms='[\"none\",\"always-in\"]' " +
  '-f rules=eval/drivers/alfworld/banks/bank-51920731165-navigate-wrongrules.json -f parser=any-line ' +
  '-f split=eval_out_of_distribution -f split_games=134; ' +
  'python3 eval/drivers/alfworld/aggregate.py (R455 wrong rules reading-r455-wrongrules.json)';
const ALFWORLD_R455_POISON2_COMMAND =
  "gh workflow run alfworld.yml -f sweep=true -f arms='[\"none\",\"always-in\"]' " +
  '-f rules=eval/drivers/alfworld/banks/bank-51920731165-navigate-poison2.json -f parser=any-line ' +
  '-f split=eval_out_of_distribution -f split_games=134; ' +
  'python3 eval/drivers/alfworld/aggregate.py (R455 poison two reading-r455-poison2.json)';
const ALFWORLD_R455_POISON4_COMMAND =
  "gh workflow run alfworld.yml -f sweep=true -f arms='[\"none\",\"always-in\"]' " +
  '-f rules=eval/drivers/alfworld/banks/bank-51920731165-navigate-poison4.json -f parser=any-line ' +
  '-f split=eval_out_of_distribution -f split_games=134; ' +
  'python3 eval/drivers/alfworld/aggregate.py (R455 poison four reading-r455-poison4.json)';

// R456 replays cortex's own BM25 pick over a kind-tagged sibling of the seven-rule navigate bank: one entry
// per game beside the whole block and the control, the third task-success point of cortex x microglia.
const ALFWORLD_R456_PACKS_COMMAND =
  "gh workflow run alfworld.yml -f sweep=true -f arms='[\"none\",\"packs\",\"always-in\"]' " +
  '-f rules=eval/drivers/alfworld/banks/bank-51920731165-navigate-packs.json ' +
  '-f packs=eval/drivers/alfworld/packs-cortex-navigate-r456.json -f parser=any-line ' +
  '-f split=eval_out_of_distribution -f split_games=134; ' +
  'python3 eval/drivers/alfworld/aggregate.py (R456 cortex packs reading-r456-packs.json)';

// R457 carries the wrong-entry dose curve to five, six and seven wrong rules appended to the untouched seven:
// the points where the wrong entries reach the clean count and pass it.
const ALFWORLD_R457_POISON5_COMMAND =
  "gh workflow run alfworld.yml -f sweep=true -f arms='[\"none\",\"always-in\"]' " +
  '-f rules=eval/drivers/alfworld/banks/bank-51920731165-navigate-poison5.json -f parser=any-line ' +
  '-f split=eval_out_of_distribution -f split_games=134; ' +
  'python3 eval/drivers/alfworld/aggregate.py (R457 poison five reading-r457-poison5.json)';
const ALFWORLD_R457_POISON6_COMMAND =
  "gh workflow run alfworld.yml -f sweep=true -f arms='[\"none\",\"always-in\"]' " +
  '-f rules=eval/drivers/alfworld/banks/bank-51920731165-navigate-poison6.json -f parser=any-line ' +
  '-f split=eval_out_of_distribution -f split_games=134; ' +
  'python3 eval/drivers/alfworld/aggregate.py (R457 poison six reading-r457-poison6.json)';
const ALFWORLD_R457_POISON7_COMMAND =
  "gh workflow run alfworld.yml -f sweep=true -f arms='[\"none\",\"always-in\"]' " +
  '-f rules=eval/drivers/alfworld/banks/bank-51920731165-navigate-poison7.json -f parser=any-line ' +
  '-f split=eval_out_of_distribution -f split_games=134; ' +
  'python3 eval/drivers/alfworld/aggregate.py (R457 poison seven reading-r457-poison7.json)';

// R458 splits the seven-rule navigate bank by what cortex's BM25 ever returns in its top three: the four
// entries it sees (0, 2, 3, 6) and the three it never returns (1, 4, 5), one sweep each.
const ALFWORLD_R458_SEEN4_COMMAND =
  "gh workflow run alfworld.yml -f sweep=true -f arms='[\"none\",\"always-in\"]' " +
  '-f rules=eval/drivers/alfworld/banks/bank-51920731165-navigate-seen4.json -f parser=any-line ' +
  '-f split=eval_out_of_distribution -f split_games=134; ' +
  'python3 eval/drivers/alfworld/aggregate.py (R458 lexical-visibility seen four reading-r458-seen4.json)';
const ALFWORLD_R458_UNSEEN3_COMMAND =
  "gh workflow run alfworld.yml -f sweep=true -f arms='[\"none\",\"always-in\"]' " +
  '-f rules=eval/drivers/alfworld/banks/bank-51920731165-navigate-unseen3.json -f parser=any-line ' +
  '-f split=eval_out_of_distribution -f split_games=134; ' +
  'python3 eval/drivers/alfworld/aggregate.py (R458 lexical-visibility unseen three reading-r458-unseen3.json)';

// R459 asks the same cortex store for two entries per game instead of one: the ranked navigate fixture at
// limit 2, three arms in one sweep (none, the two-entry pack, the whole seven-rule block).
const ALFWORLD_R459_RECALL2_COMMAND =
  "gh workflow run alfworld.yml -f sweep=true -f arms='[\"none\",\"packs\",\"always-in\"]' " +
  '-f rules=eval/drivers/alfworld/banks/bank-51920731165-navigate-packs.json ' +
  '-f packs=eval/drivers/alfworld/packs-cortex-navigate-r459.json -f parser=any-line ' +
  '-f split=eval_out_of_distribution -f split_games=134; ' +
  'python3 eval/drivers/alfworld/aggregate.py (R459 cortex recall two reading-r459-recall2.json)';

// R460 carries the wrong-entry dose past parity: eight, ten and thirteen wrong rules appended to the seven.
const ALFWORLD_R460_POISON8_COMMAND =
  "gh workflow run alfworld.yml -f sweep=true -f arms='[\"none\",\"always-in\"]' " +
  '-f rules=eval/drivers/alfworld/banks/bank-51920731165-navigate-poison8.json -f parser=any-line ' +
  '-f split=eval_out_of_distribution -f split_games=134; ' +
  'python3 eval/drivers/alfworld/aggregate.py (R460 poison eight reading-r460-poison8.json)';
const ALFWORLD_R460_POISON10_COMMAND =
  "gh workflow run alfworld.yml -f sweep=true -f arms='[\"none\",\"always-in\"]' " +
  '-f rules=eval/drivers/alfworld/banks/bank-51920731165-navigate-poison10.json -f parser=any-line ' +
  '-f split=eval_out_of_distribution -f split_games=134; ' +
  'python3 eval/drivers/alfworld/aggregate.py (R460 poison ten reading-r460-poison10.json)';
const ALFWORLD_R460_POISON13_COMMAND =
  "gh workflow run alfworld.yml -f sweep=true -f arms='[\"none\",\"always-in\"]' " +
  '-f rules=eval/drivers/alfworld/banks/bank-51920731165-navigate-poison13.json -f parser=any-line ' +
  '-f split=eval_out_of_distribution -f split_games=134; ' +
  'python3 eval/drivers/alfworld/aggregate.py (R460 poison thirteen reading-r460-poison13.json)';

// R461 widens cortex's ranked pick to three and to four entries: the same store, the same bank, limit 3/4.
const ALFWORLD_R461_K3_COMMAND =
  "gh workflow run alfworld.yml -f sweep=true -f arms='[\"none\",\"packs\",\"always-in\"]' " +
  '-f rules=eval/drivers/alfworld/banks/bank-51920731165-navigate-packs.json ' +
  '-f packs=eval/drivers/alfworld/packs-cortex-navigate-r461-k3.json -f parser=any-line ' +
  '-f split=eval_out_of_distribution -f split_games=134; ' +
  'python3 eval/drivers/alfworld/aggregate.py (R461 cortex width three reading-r461-k3.json)';
const ALFWORLD_R461_K4_COMMAND =
  "gh workflow run alfworld.yml -f sweep=true -f arms='[\"none\",\"packs\",\"always-in\"]' " +
  '-f rules=eval/drivers/alfworld/banks/bank-51920731165-navigate-packs.json ' +
  '-f packs=eval/drivers/alfworld/packs-cortex-navigate-r461-k4.json -f parser=any-line ' +
  '-f split=eval_out_of_distribution -f split_games=134; ' +
  'python3 eval/drivers/alfworld/aggregate.py (R461 cortex width four reading-r461-k4.json)';

// R462 fills the wrong-entry dose points around the R460 ten-wrong dip and replicates the ten-wrong cell.
const ALFWORLD_R462_POISON9_COMMAND =
  "gh workflow run alfworld.yml -f sweep=true -f arms='[\"none\",\"always-in\"]' " +
  '-f rules=eval/drivers/alfworld/banks/bank-51920731165-navigate-poison9.json -f parser=any-line ' +
  '-f split=eval_out_of_distribution -f split_games=134; ' +
  'python3 eval/drivers/alfworld/aggregate.py (R462 poison nine reading-r462-poison9.json)';
const ALFWORLD_R462_POISON11_COMMAND =
  "gh workflow run alfworld.yml -f sweep=true -f arms='[\"none\",\"always-in\"]' " +
  '-f rules=eval/drivers/alfworld/banks/bank-51920731165-navigate-poison11.json -f parser=any-line ' +
  '-f split=eval_out_of_distribution -f split_games=134; ' +
  'python3 eval/drivers/alfworld/aggregate.py (R462 poison eleven reading-r462-poison11.json)';
const ALFWORLD_R462_POISON12_COMMAND =
  "gh workflow run alfworld.yml -f sweep=true -f arms='[\"none\",\"always-in\"]' " +
  '-f rules=eval/drivers/alfworld/banks/bank-51920731165-navigate-poison12.json -f parser=any-line ' +
  '-f split=eval_out_of_distribution -f split_games=134; ' +
  'python3 eval/drivers/alfworld/aggregate.py (R462 poison twelve reading-r462-poison12.json)';
const ALFWORLD_R462_POISON10REP_COMMAND =
  "gh workflow run alfworld.yml -f sweep=true -f arms='[\"none\",\"always-in\"]' " +
  '-f rules=eval/drivers/alfworld/banks/bank-51920731165-navigate-poison10.json -f parser=any-line ' +
  '-f split=eval_out_of_distribution -f split_games=134; ' +
  'python3 eval/drivers/alfworld/aggregate.py (R462 poison ten replicate reading-r462-poison10rep.json)';

// R463 ablates the four visible navigate rules by one entry: the 0/3 swap (drop the lowest-voted rule 6) and
// the failure-diagnosis rule dropped (entry 2).
const ALFWORLD_R463_MINUS6_COMMAND =
  "gh workflow run alfworld.yml -f sweep=true -f arms='[\"none\",\"always-in\"]' " +
  '-f rules=eval/drivers/alfworld/banks/bank-51920731165-navigate-minus6.json -f parser=any-line ' +
  '-f split=eval_out_of_distribution -f split_games=134; ' +
  'python3 eval/drivers/alfworld/aggregate.py (R463 minus six reading-r463-minus6.json)';
const ALFWORLD_R463_MINUS2_COMMAND =
  "gh workflow run alfworld.yml -f sweep=true -f arms='[\"none\",\"always-in\"]' " +
  '-f rules=eval/drivers/alfworld/banks/bank-51920731165-navigate-minus2.json -f parser=any-line ' +
  '-f split=eval_out_of_distribution -f split_games=134; ' +
  'python3 eval/drivers/alfworld/aggregate.py (R463 minus two reading-r463-minus2.json)';

// R464 replicates the nine-wrong dose on the unchanged R462 bank.
const ALFWORLD_R464_POISON9REP_COMMAND =
  "gh workflow run alfworld.yml -f sweep=true -f arms='[\"none\",\"always-in\"]' " +
  '-f rules=eval/drivers/alfworld/banks/bank-51920731165-navigate-poison9.json -f parser=any-line ' +
  '-f split=eval_out_of_distribution -f split_games=134; ' +
  'python3 eval/drivers/alfworld/aggregate.py (R464 poison nine replicate reading-r464-poison9rep.json)';

// R465 rewrites the retry clause of the minus2 triple (noretry) and reads the budget floor at cap 40.
const ALFWORLD_R465_NORETRY50_COMMAND =
  "gh workflow run alfworld.yml -f sweep=true -f arms='[\"none\",\"always-in\"]' " +
  '-f rules=eval/drivers/alfworld/banks/bank-51920731165-navigate-noretry.json -f parser=any-line ' +
  '-f split=eval_out_of_distribution -f split_games=134; ' +
  'python3 eval/drivers/alfworld/aggregate.py (R465 noretry reading-r465-noretry50.json)';
const ALFWORLD_R465_NORETRY40_COMMAND =
  "gh workflow run alfworld.yml -f sweep=true -f arms='[\"none\",\"always-in\"]' " +
  '-f rules=eval/drivers/alfworld/banks/bank-51920731165-navigate-noretry.json -f parser=any-line ' +
  '-f max_steps=40 -f split=eval_out_of_distribution -f split_games=134; ' +
  'python3 eval/drivers/alfworld/aggregate.py (R465 noretry cap 40 reading-r465-noretry40.json)';
const ALFWORLD_R465_MINUS2_40_COMMAND =
  "gh workflow run alfworld.yml -f sweep=true -f arms='[\"none\",\"always-in\"]' " +
  '-f rules=eval/drivers/alfworld/banks/bank-51920731165-navigate-minus2.json -f parser=any-line ' +
  '-f max_steps=40 -f split=eval_out_of_distribution -f split_games=134; ' +
  'python3 eval/drivers/alfworld/aggregate.py (R465 minus2 cap 40 reading-r465-minus2-40.json)';
const ALFWORLD_R465_SEEN4_40_COMMAND =
  "gh workflow run alfworld.yml -f sweep=true -f arms='[\"none\",\"always-in\"]' " +
  '-f rules=eval/drivers/alfworld/banks/bank-51920731165-navigate-seen4.json -f parser=any-line ' +
  '-f max_steps=40 -f split=eval_out_of_distribution -f split_games=134; ' +
  'python3 eval/drivers/alfworld/aggregate.py (R465 seen4 cap 40 reading-r465-seen4-40.json)';
const ALFWORLD_R465_POISON9_40_COMMAND =
  "gh workflow run alfworld.yml -f sweep=true -f arms='[\"none\",\"always-in\"]' " +
  '-f rules=eval/drivers/alfworld/banks/bank-51920731165-navigate-poison9.json -f parser=any-line ' +
  '-f max_steps=40 -f split=eval_out_of_distribution -f split_games=134; ' +
  'python3 eval/drivers/alfworld/aggregate.py (R465 poison9 cap 40 reading-r465-poison9-40.json)';

// R466 moves the standing default question to one window: the candidate, its parent and the incumbent at cap 50.
const ALFWORLD_R466_NORETRY_COMMAND =
  "gh workflow run alfworld.yml -f sweep=true -f arms='[\"none\",\"always-in\"]' " +
  '-f rules=eval/drivers/alfworld/banks/bank-51920731165-navigate-noretry.json -f parser=any-line ' +
  '-f not_before=04:00 -f split=eval_out_of_distribution -f split_games=134; ' +
  'python3 eval/drivers/alfworld/aggregate.py (R466 noretry default head-to-head reading-r466-noretry.json)';
const ALFWORLD_R466_MINUS2_COMMAND =
  "gh workflow run alfworld.yml -f sweep=true -f arms='[\"none\",\"always-in\"]' " +
  '-f rules=eval/drivers/alfworld/banks/bank-51920731165-navigate-minus2.json -f parser=any-line ' +
  '-f not_before=04:00 -f split=eval_out_of_distribution -f split_games=134; ' +
  'python3 eval/drivers/alfworld/aggregate.py (R466 minus2 default head-to-head reading-r466-minus2.json)';
const ALFWORLD_R466_SEVEN_COMMAND =
  "gh workflow run alfworld.yml -f sweep=true -f arms='[\"none\",\"always-in\"]' " +
  '-f rules=eval/drivers/alfworld/banks/bank-51920731165-restore-navigate.json -f parser=any-line ' +
  '-f not_before=04:00 -f split=eval_out_of_distribution -f split_games=134; ' +
  'python3 eval/drivers/alfworld/aggregate.py (R466 incumbent default head-to-head reading-r466-seven.json)';
const ALFWORLD_R466_HEADTOHEAD_COMMAND =
  'python3 eval/drivers/alfworld/aggregate.py --relabel (the twelve treatment slices by input path to ' +
  'always-in@noretry / always-in@minus2 / always-in@seven) --compare ' +
  '"always-in@noretry,always-in@seven;always-in@noretry,always-in@minus2;always-in@minus2,always-in@seven" ' +
  '(R466 head-to-head join reading-r466-headtohead.json)';

// R467 leaves one entry out of the noretry triple: does a two-entry pack hold the cap-50 frontier?
const ALFWORLD_R467_NORETRY_COMMAND =
  "gh workflow run alfworld.yml -f sweep=true -f arms='[\"none\",\"always-in\"]' " +
  '-f rules=eval/drivers/alfworld/banks/bank-51920731165-navigate-noretry.json -f parser=any-line ' +
  '-f not_before=10:00 -f split=eval_out_of_distribution -f split_games=134; ' +
  'python3 eval/drivers/alfworld/aggregate.py (R467 noretry third draw reading-r467-noretry.json)';
const ALFWORLD_R467_NOPUT_COMMAND =
  "gh workflow run alfworld.yml -f sweep=true -f arms='[\"none\",\"always-in\"]' " +
  '-f rules=eval/drivers/alfworld/banks/bank-51920731165-navigate-noretry-noput.json -f parser=any-line ' +
  '-f not_before=10:00 -f split=eval_out_of_distribution -f split_games=134; ' +
  'python3 eval/drivers/alfworld/aggregate.py (R467 leave-one-out without the put/move fallback reading-r467-noput.json)';
const ALFWORLD_R467_NOSEARCH_COMMAND =
  "gh workflow run alfworld.yml -f sweep=true -f arms='[\"none\",\"always-in\"]' " +
  '-f rules=eval/drivers/alfworld/banks/bank-51920731165-navigate-noretry-nosearch.json -f parser=any-line ' +
  '-f not_before=10:00 -f split=eval_out_of_distribution -f split_games=134; ' +
  'python3 eval/drivers/alfworld/aggregate.py (R467 leave-one-out without the search-order rule reading-r467-nosearch.json)';
const ALFWORLD_R467_NONAV_COMMAND =
  "gh workflow run alfworld.yml -f sweep=true -f arms='[\"none\",\"always-in\"]' " +
  '-f rules=eval/drivers/alfworld/banks/bank-51920731165-navigate-noretry-nonav.json -f parser=any-line ' +
  '-f not_before=10:00 -f split=eval_out_of_distribution -f split_games=134; ' +
  'python3 eval/drivers/alfworld/aggregate.py (R467 leave-one-out without the navigation rule reading-r467-nonav.json)';
const ALFWORLD_R467_HEADTOHEAD_COMMAND =
  'python3 eval/drivers/alfworld/aggregate.py --relabel (the sixteen treatment slices by input path to ' +
  'always-in@noretry / always-in@noput / always-in@nosearch / always-in@nonav) --compare ' +
  '"always-in@noretry,always-in@noput;always-in@noretry,always-in@nosearch;always-in@noretry,always-in@nonav" ' +
  '(R467 head-to-head join reading-r467-headtohead.json)';

// R468 re-registers the standing default on a candidate-versus-incumbent margin: nonav, noretry, the incumbent.
const ALFWORLD_R468_NONAV_COMMAND =
  "gh workflow run alfworld.yml -f sweep=true -f arms='[\"none\",\"always-in\"]' " +
  '-f rules=eval/drivers/alfworld/banks/bank-51920731165-navigate-noretry-nonav.json -f parser=any-line ' +
  '-f max_steps=50 -f split=eval_out_of_distribution -f split_games=134; ' +
  'python3 eval/drivers/alfworld/aggregate.py (R468 nonav default re-registration reading-r468-nonav.json)';
const ALFWORLD_R468_NORETRY_COMMAND =
  "gh workflow run alfworld.yml -f sweep=true -f arms='[\"none\",\"always-in\"]' " +
  '-f rules=eval/drivers/alfworld/banks/bank-51920731165-navigate-noretry.json -f parser=any-line ' +
  '-f max_steps=50 -f split=eval_out_of_distribution -f split_games=134; ' +
  'python3 eval/drivers/alfworld/aggregate.py (R468 noretry fourth draw reading-r468-noretry.json)';
const ALFWORLD_R468_INCUMBENT_COMMAND =
  "gh workflow run alfworld.yml -f sweep=true -f arms='[\"none\",\"always-in\"]' " +
  '-f rules=eval/drivers/alfworld/banks/bank-51920731165-restore-navigate.json -f parser=any-line ' +
  '-f max_steps=50 -f split=eval_out_of_distribution -f split_games=134; ' +
  'python3 eval/drivers/alfworld/aggregate.py (R468 incumbent reading-r468-incumbent.json)';
const ALFWORLD_R468_HEADTOHEAD_COMMAND =
  'python3 eval/drivers/alfworld/aggregate.py --relabel (the twelve treatment slices by input path to ' +
  'always-in@nonav / always-in@noretry / always-in@incumbent) --compare ' +
  '"always-in@nonav,always-in@incumbent;always-in@noretry,always-in@incumbent;always-in@nonav,always-in@noretry" ' +
  '(R468 head-to-head join reading-r468-headtohead.json)';

// R469 reads a bank grown on 140 `train` games on the second split (eval_in_distribution, 140 games) and on
// the held-out 134, with the held-out cell joined against the standing default nonav.
const ALFWORLD_R469_SEEN_COMMAND =
  "gh workflow run alfworld.yml -f sweep=true -f arms='[\"none\",\"always-in\"]' " +
  '-f rules=eval/drivers/alfworld/banks/bank-52315326982-train.json -f parser=any-line ' +
  '-f max_steps=50 -f split=eval_in_distribution -f split_games=140; ' +
  'python3 eval/drivers/alfworld/aggregate.py (R469 second-split generalisation, seen cell reading-r469-seen.json)';
const ALFWORLD_R469_HELDOUT_COMMAND =
  "gh workflow run alfworld.yml -f sweep=true -f arms='[\"none\",\"always-in\"]' " +
  '-f rules=eval/drivers/alfworld/banks/bank-52315326982-train.json -f parser=any-line ' +
  '-f max_steps=50 -f split=eval_out_of_distribution -f split_games=134; ' +
  'python3 eval/drivers/alfworld/aggregate.py (R469 held-out cell reading-r469-heldout.json)';
const ALFWORLD_R469_HEADTOHEAD_COMMAND =
  'python3 eval/drivers/alfworld/aggregate.py --relabel (the eight treatment slices of the held-out sweep ' +
  'and R468\'s nonav sweep by input path to always-in@trainbank / always-in@nonav) --compare ' +
  '"always-in@trainbank,always-in@nonav" (R469 head-to-head join reading-r469-headtohead.json)';

const SINGLE_SECTION: ReadonlySet<string> = new Set([
  ALFWORLD_R426,
  ALFWORLD_R427,
  ALFWORLD_R429,
  ALFWORLD_R430,
  ALFWORLD_R434,
  ALFWORLD_R436,
  ALFWORLD_R437,
  ALFWORLD_R438,
  ALFWORLD_R439,
  ALFWORLD_R440,
  ALFWORLD_R441,
  ALFWORLD_R442,
  ALFWORLD_R443_TAKE,
  ALFWORLD_R443_PLACE,
  ALFWORLD_R443_NAVIGATE,
  ALFWORLD_R444_REPRO,
  ALFWORLD_R444_REFINE,
  ALFWORLD_R445_LOO_ALTVERB,
  ALFWORLD_R445_LOO_VERIFY,
  ALFWORLD_R445_LOO_FIRSTRECEP,
  ALFWORLD_R445_LOO_MULTIINST,
  ALFWORLD_R445_WORDONE,
  ALFWORLD_R446_GATEKIND,
  ALFWORLD_R446_MINIMAL3,
  ALFWORLD_R447_KINDFIX,
  ALFWORLD_R447_STATEPAIR,
  ALFWORLD_R448_PLAIN,
  ALFWORLD_R448_GUARD,
  ALFWORLD_R448_LEDGER,
  ALFWORLD_R448_BOTH,
  ALFWORLD_R449_BOUNDARY,
  ALFWORLD_R449_CAP60,
  ALFWORLD_R449_BOTH60,
  ALFWORLD_R450_BOTH50A,
  ALFWORLD_R450_BOTH50B,
  ALFWORLD_R450_BOTH60B,
  ALFWORLD_R450_PLAIN50D,
  ALFWORLD_R452,
  ALFWORLD_R453,
  ALFWORLD_R454_POISON,
  ALFWORLD_R454_POISONCAL,
  ALFWORLD_R454_CAL,
  ALFWORLD_R455_WRONG,
  ALFWORLD_R455_POISON2,
  ALFWORLD_R455_POISON4,
  ALFWORLD_R456_PACKS,
  ALFWORLD_R457_POISON5,
  ALFWORLD_R457_POISON6,
  ALFWORLD_R457_POISON7,
  ALFWORLD_R458_SEEN4,
  ALFWORLD_R458_UNSEEN3,
  ALFWORLD_R459_RECALL2,
  ALFWORLD_R460_POISON8,
  ALFWORLD_R460_POISON10,
  ALFWORLD_R460_POISON13,
  ALFWORLD_R461_K3,
  ALFWORLD_R461_K4,
  ALFWORLD_R462_POISON9,
  ALFWORLD_R462_POISON11,
  ALFWORLD_R462_POISON12,
  ALFWORLD_R462_POISON10REP,
  ALFWORLD_R463_MINUS6,
  ALFWORLD_R463_MINUS2,
  ALFWORLD_R464_POISON9REP,
  ALFWORLD_R465_NORETRY50,
  ALFWORLD_R465_NORETRY40,
  ALFWORLD_R465_MINUS2_40,
  ALFWORLD_R465_SEEN4_40,
  ALFWORLD_R465_POISON9_40,
  ALFWORLD_R466_NORETRY,
  ALFWORLD_R466_MINUS2,
  ALFWORLD_R466_SEVEN,
  ALFWORLD_R466_HEADTOHEAD,
  ALFWORLD_R467_NORETRY,
  ALFWORLD_R467_NOPUT,
  ALFWORLD_R467_NOSEARCH,
  ALFWORLD_R467_NONAV,
  ALFWORLD_R467_HEADTOHEAD,
  ALFWORLD_R468_NONAV,
  ALFWORLD_R468_NORETRY,
  ALFWORLD_R468_INCUMBENT,
  ALFWORLD_R468_HEADTOHEAD,
  ALFWORLD_R469_SEEN,
  ALFWORLD_R469_HELDOUT,
  ALFWORLD_R469_HEADTOHEAD,
]);

// R469's seen cell is the one single-section entry read on eval_in_distribution (valid_seen, 140 games)
// instead of the held-out 134, so its card names that section rather than valid_unseen.
const SEEN_SECTION: ReadonlySet<string> = new Set([ALFWORLD_R469_SEEN]);

// Per-reading presentation tokens.
//
// R445 extracted these from three nested ternary chains that had grown to sixteen branches: a reading's
// card token, its harness-card command and its contrast id suffix are one row here, so a new reading is a
// row rather than another level of nesting. The default for an unlisted path is what the chains used to
// do: a card keyed only on model and sample, the lane's whole-split command, and a bare contrast id.
const ALFWORLD_CARD_TOKENS: Readonly<Record<string, string>> = {
  [ALFWORLD_R429]: 'aligned',
  [ALFWORLD_R430]: 'episodic',
  [ALFWORLD_R434]: 'packs',
  [ALFWORLD_R436]: 'samepool',
  [ALFWORLD_R437]: 'union',
  [ALFWORLD_R438]: 'no-move',
  [ALFWORLD_R439]: 'move-only',
  [ALFWORLD_R440]: 'contrast',
  [ALFWORLD_R441]: 'seeded',
  [ALFWORLD_R442]: 'top6',
  [ALFWORLD_R443_TAKE]: 'restore-take',
  [ALFWORLD_R443_PLACE]: 'restore-place',
  [ALFWORLD_R443_NAVIGATE]: 'restore-navigate',
  [ALFWORLD_R444_REPRO]: 'repro',
  [ALFWORLD_R444_REFINE]: 'refine',
  [ALFWORLD_R445_LOO_ALTVERB]: 'loo-altverb',
  [ALFWORLD_R445_LOO_VERIFY]: 'loo-verify',
  [ALFWORLD_R445_LOO_FIRSTRECEP]: 'loo-firstrecep',
  [ALFWORLD_R445_LOO_MULTIINST]: 'loo-multiinst',
  [ALFWORLD_R445_WORDONE]: 'wordone',
  [ALFWORLD_R446_GATEKIND]: 'gatekind',
  [ALFWORLD_R446_MINIMAL3]: 'minimal3',
  [ALFWORLD_R447_KINDFIX]: 'kindfix',
  [ALFWORLD_R447_STATEPAIR]: 'statepair',
  [ALFWORLD_R448_PLAIN]: 'plain',
  [ALFWORLD_R448_GUARD]: 'guard',
  [ALFWORLD_R448_LEDGER]: 'ledger',
  [ALFWORLD_R448_BOTH]: 'both',
  [ALFWORLD_R449_BOUNDARY]: 'boundary',
  [ALFWORLD_R449_CAP60]: 'cap60',
  [ALFWORLD_R449_BOTH60]: 'bothcap60',
  [ALFWORLD_R450_BOTH50A]: 'both50a',
  [ALFWORLD_R450_BOTH50B]: 'both50b',
  [ALFWORLD_R450_BOTH60B]: 'both60b',
  [ALFWORLD_R450_PLAIN50D]: 'plain50d',
  [ALFWORLD_R452]: 'sham',
  [ALFWORLD_R453]: 'filler',
  [ALFWORLD_R454_POISON]: 'poison',
  [ALFWORLD_R454_POISONCAL]: 'poisoncal',
  [ALFWORLD_R454_CAL]: 'cal',
  [ALFWORLD_R455_WRONG]: 'wrongrules',
  [ALFWORLD_R455_POISON2]: 'poison2',
  [ALFWORLD_R455_POISON4]: 'poison4',
  [ALFWORLD_R456_PACKS]: 'packsnav',
  [ALFWORLD_R457_POISON5]: 'poison5',
  [ALFWORLD_R457_POISON6]: 'poison6',
  [ALFWORLD_R457_POISON7]: 'poison7',
  [ALFWORLD_R458_SEEN4]: 'seen4',
  [ALFWORLD_R458_UNSEEN3]: 'unseen3',
  [ALFWORLD_R459_RECALL2]: 'recall2',
  [ALFWORLD_R460_POISON8]: 'poison8',
  [ALFWORLD_R460_POISON10]: 'poison10',
  [ALFWORLD_R460_POISON13]: 'poison13',
  [ALFWORLD_R461_K3]: 'k3',
  [ALFWORLD_R461_K4]: 'k4',
  [ALFWORLD_R462_POISON9]: 'poison9',
  [ALFWORLD_R462_POISON11]: 'poison11',
  [ALFWORLD_R462_POISON12]: 'poison12',
  [ALFWORLD_R462_POISON10REP]: 'poison10rep',
  [ALFWORLD_R463_MINUS6]: 'minus6',
  [ALFWORLD_R463_MINUS2]: 'minus2',
  [ALFWORLD_R464_POISON9REP]: 'poison9rep',
  [ALFWORLD_R465_NORETRY50]: 'noretry50',
  [ALFWORLD_R465_NORETRY40]: 'noretry40',
  [ALFWORLD_R465_MINUS2_40]: 'minus2-40',
  [ALFWORLD_R465_SEEN4_40]: 'seen4-40',
  [ALFWORLD_R465_POISON9_40]: 'poison9-40',
  [ALFWORLD_R466_NORETRY]: 'noretry-50',
  [ALFWORLD_R466_MINUS2]: 'minus2-50',
  [ALFWORLD_R466_SEVEN]: 'seven-50',
  [ALFWORLD_R466_HEADTOHEAD]: 'headtohead',
  [ALFWORLD_R467_NORETRY]: 'lo-noretry-50',
  [ALFWORLD_R467_NOPUT]: 'lo-noput-50',
  [ALFWORLD_R467_NOSEARCH]: 'lo-nosearch-50',
  [ALFWORLD_R467_NONAV]: 'lo-nonav-50',
  [ALFWORLD_R467_HEADTOHEAD]: 'lo-headtohead',
  [ALFWORLD_R468_NONAV]: 'reg-nonav-50',
  [ALFWORLD_R468_NORETRY]: 'reg-noretry-50',
  [ALFWORLD_R468_INCUMBENT]: 'reg-incumbent-50',
  [ALFWORLD_R468_HEADTOHEAD]: 'reg-headtohead',
  [ALFWORLD_R469_SEEN]: 'split-seen-50',
  [ALFWORLD_R469_HELDOUT]: 'split-heldout-50',
  [ALFWORLD_R469_HEADTOHEAD]: 'split-headtohead',
};

const ALFWORLD_COMMANDS: Readonly<Record<string, string>> = {
  [ALFWORLD_R426]: ALFWORLD_R426_COMMAND,
  [ALFWORLD_R427]: ALFWORLD_R427_COMMAND,
  [ALFWORLD_R429]: ALFWORLD_R429_COMMAND,
  [ALFWORLD_R430]: ALFWORLD_R430_COMMAND,
  [ALFWORLD_R434]: ALFWORLD_R434_COMMAND,
  [ALFWORLD_R436]: ALFWORLD_R436_COMMAND,
  [ALFWORLD_R437]: ALFWORLD_R437_COMMAND,
  [ALFWORLD_R438]: ALFWORLD_R438_COMMAND,
  [ALFWORLD_R439]: ALFWORLD_R439_COMMAND,
  [ALFWORLD_R440]: ALFWORLD_R440_COMMAND,
  [ALFWORLD_R441]: ALFWORLD_R441_COMMAND,
  [ALFWORLD_R442]: ALFWORLD_R442_COMMAND,
  [ALFWORLD_R443_TAKE]: ALFWORLD_R443_TAKE_COMMAND,
  [ALFWORLD_R443_PLACE]: ALFWORLD_R443_PLACE_COMMAND,
  [ALFWORLD_R443_NAVIGATE]: ALFWORLD_R443_NAVIGATE_COMMAND,
  [ALFWORLD_R444_REPRO]: ALFWORLD_R444_REPRO_COMMAND,
  [ALFWORLD_R444_REFINE]: ALFWORLD_R444_REFINE_COMMAND,
  [ALFWORLD_R445_LOO_ALTVERB]: ALFWORLD_R445_LOO_ALTVERB_COMMAND,
  [ALFWORLD_R445_LOO_VERIFY]: ALFWORLD_R445_LOO_VERIFY_COMMAND,
  [ALFWORLD_R445_LOO_FIRSTRECEP]: ALFWORLD_R445_LOO_FIRSTRECEP_COMMAND,
  [ALFWORLD_R445_LOO_MULTIINST]: ALFWORLD_R445_LOO_MULTIINST_COMMAND,
  [ALFWORLD_R445_WORDONE]: ALFWORLD_R445_WORDONE_COMMAND,
  [ALFWORLD_R446_GATEKIND]: ALFWORLD_R446_GATEKIND_COMMAND,
  [ALFWORLD_R446_MINIMAL3]: ALFWORLD_R446_MINIMAL3_COMMAND,
  [ALFWORLD_R447_KINDFIX]: ALFWORLD_R447_KINDFIX_COMMAND,
  [ALFWORLD_R447_STATEPAIR]: ALFWORLD_R447_STATEPAIR_COMMAND,
  [ALFWORLD_R448_PLAIN]: ALFWORLD_R448_PLAIN_COMMAND,
  [ALFWORLD_R448_GUARD]: ALFWORLD_R448_GUARD_COMMAND,
  [ALFWORLD_R448_LEDGER]: ALFWORLD_R448_LEDGER_COMMAND,
  [ALFWORLD_R448_BOTH]: ALFWORLD_R448_BOTH_COMMAND,
  [ALFWORLD_R449_BOUNDARY]: ALFWORLD_R449_BOUNDARY_COMMAND,
  [ALFWORLD_R449_CAP60]: ALFWORLD_R449_CAP60_COMMAND,
  [ALFWORLD_R449_BOTH60]: ALFWORLD_R449_BOTH60_COMMAND,
  [ALFWORLD_R450_BOTH50A]: ALFWORLD_R450_BOTH50A_COMMAND,
  [ALFWORLD_R450_BOTH50B]: ALFWORLD_R450_BOTH50B_COMMAND,
  [ALFWORLD_R450_BOTH60B]: ALFWORLD_R450_BOTH60B_COMMAND,
  [ALFWORLD_R450_PLAIN50D]: ALFWORLD_R450_PLAIN50D_COMMAND,
  [ALFWORLD_R452]: ALFWORLD_R452_COMMAND,
  [ALFWORLD_R453]: ALFWORLD_R453_COMMAND,
  [ALFWORLD_R454_POISON]: ALFWORLD_R454_POISON_COMMAND,
  [ALFWORLD_R454_POISONCAL]: ALFWORLD_R454_POISONCAL_COMMAND,
  [ALFWORLD_R454_CAL]: ALFWORLD_R454_CAL_COMMAND,
  [ALFWORLD_R455_WRONG]: ALFWORLD_R455_WRONG_COMMAND,
  [ALFWORLD_R455_POISON2]: ALFWORLD_R455_POISON2_COMMAND,
  [ALFWORLD_R455_POISON4]: ALFWORLD_R455_POISON4_COMMAND,
  [ALFWORLD_R456_PACKS]: ALFWORLD_R456_PACKS_COMMAND,
  [ALFWORLD_R457_POISON5]: ALFWORLD_R457_POISON5_COMMAND,
  [ALFWORLD_R457_POISON6]: ALFWORLD_R457_POISON6_COMMAND,
  [ALFWORLD_R457_POISON7]: ALFWORLD_R457_POISON7_COMMAND,
  [ALFWORLD_R458_SEEN4]: ALFWORLD_R458_SEEN4_COMMAND,
  [ALFWORLD_R458_UNSEEN3]: ALFWORLD_R458_UNSEEN3_COMMAND,
  [ALFWORLD_R459_RECALL2]: ALFWORLD_R459_RECALL2_COMMAND,
  [ALFWORLD_R460_POISON8]: ALFWORLD_R460_POISON8_COMMAND,
  [ALFWORLD_R460_POISON10]: ALFWORLD_R460_POISON10_COMMAND,
  [ALFWORLD_R460_POISON13]: ALFWORLD_R460_POISON13_COMMAND,
  [ALFWORLD_R461_K3]: ALFWORLD_R461_K3_COMMAND,
  [ALFWORLD_R461_K4]: ALFWORLD_R461_K4_COMMAND,
  [ALFWORLD_R462_POISON9]: ALFWORLD_R462_POISON9_COMMAND,
  [ALFWORLD_R462_POISON11]: ALFWORLD_R462_POISON11_COMMAND,
  [ALFWORLD_R462_POISON12]: ALFWORLD_R462_POISON12_COMMAND,
  [ALFWORLD_R462_POISON10REP]: ALFWORLD_R462_POISON10REP_COMMAND,
  [ALFWORLD_R463_MINUS6]: ALFWORLD_R463_MINUS6_COMMAND,
  [ALFWORLD_R463_MINUS2]: ALFWORLD_R463_MINUS2_COMMAND,
  [ALFWORLD_R464_POISON9REP]: ALFWORLD_R464_POISON9REP_COMMAND,
  [ALFWORLD_R465_NORETRY50]: ALFWORLD_R465_NORETRY50_COMMAND,
  [ALFWORLD_R465_NORETRY40]: ALFWORLD_R465_NORETRY40_COMMAND,
  [ALFWORLD_R465_MINUS2_40]: ALFWORLD_R465_MINUS2_40_COMMAND,
  [ALFWORLD_R465_SEEN4_40]: ALFWORLD_R465_SEEN4_40_COMMAND,
  [ALFWORLD_R465_POISON9_40]: ALFWORLD_R465_POISON9_40_COMMAND,
  [ALFWORLD_R466_NORETRY]: ALFWORLD_R466_NORETRY_COMMAND,
  [ALFWORLD_R466_MINUS2]: ALFWORLD_R466_MINUS2_COMMAND,
  [ALFWORLD_R466_SEVEN]: ALFWORLD_R466_SEVEN_COMMAND,
  [ALFWORLD_R466_HEADTOHEAD]: ALFWORLD_R466_HEADTOHEAD_COMMAND,
  [ALFWORLD_R467_NORETRY]: ALFWORLD_R467_NORETRY_COMMAND,
  [ALFWORLD_R467_NOPUT]: ALFWORLD_R467_NOPUT_COMMAND,
  [ALFWORLD_R467_NOSEARCH]: ALFWORLD_R467_NOSEARCH_COMMAND,
  [ALFWORLD_R467_NONAV]: ALFWORLD_R467_NONAV_COMMAND,
  [ALFWORLD_R467_HEADTOHEAD]: ALFWORLD_R467_HEADTOHEAD_COMMAND,
  [ALFWORLD_R468_NONAV]: ALFWORLD_R468_NONAV_COMMAND,
  [ALFWORLD_R468_NORETRY]: ALFWORLD_R468_NORETRY_COMMAND,
  [ALFWORLD_R468_INCUMBENT]: ALFWORLD_R468_INCUMBENT_COMMAND,
  [ALFWORLD_R468_HEADTOHEAD]: ALFWORLD_R468_HEADTOHEAD_COMMAND,
  [ALFWORLD_R469_SEEN]: ALFWORLD_R469_SEEN_COMMAND,
  [ALFWORLD_R469_HELDOUT]: ALFWORLD_R469_HELDOUT_COMMAND,
  [ALFWORLD_R469_HEADTOHEAD]: ALFWORLD_R469_HEADTOHEAD_COMMAND,
};

const ALFWORLD_ID_SUFFIXES: Readonly<Record<string, string>> = {
  [ALFWORLD_R429]: '-aligned',
  [ALFWORLD_R434]: '-packs',
  [ALFWORLD_R436]: '-samepool',
  [ALFWORLD_R437]: '-union',
  [ALFWORLD_R438]: '-no-move',
  [ALFWORLD_R439]: '-move-only',
  [ALFWORLD_R440]: '-contrast',
  [ALFWORLD_R441]: '-seeded',
  [ALFWORLD_R442]: '-top6',
  [ALFWORLD_R443_TAKE]: '-restore-take',
  [ALFWORLD_R443_PLACE]: '-restore-place',
  [ALFWORLD_R443_NAVIGATE]: '-restore-navigate',
  [ALFWORLD_R444_REPRO]: '-repro',
  [ALFWORLD_R444_REFINE]: '-refine',
  [ALFWORLD_R445_LOO_ALTVERB]: '-loo-altverb',
  [ALFWORLD_R445_LOO_VERIFY]: '-loo-verify',
  [ALFWORLD_R445_LOO_FIRSTRECEP]: '-loo-firstrecep',
  [ALFWORLD_R445_LOO_MULTIINST]: '-loo-multiinst',
  [ALFWORLD_R445_WORDONE]: '-wordone',
  [ALFWORLD_R446_GATEKIND]: '-gatekind',
  [ALFWORLD_R446_MINIMAL3]: '-minimal3',
  [ALFWORLD_R447_KINDFIX]: '-kindfix',
  [ALFWORLD_R447_STATEPAIR]: '-statepair',
  [ALFWORLD_R448_PLAIN]: '-plain',
  [ALFWORLD_R448_GUARD]: '-guard',
  [ALFWORLD_R448_LEDGER]: '-ledger',
  [ALFWORLD_R448_BOTH]: '-both',
  [ALFWORLD_R449_BOUNDARY]: '-boundary',
  [ALFWORLD_R449_CAP60]: '-cap60',
  [ALFWORLD_R449_BOTH60]: '-bothcap60',
  [ALFWORLD_R450_BOTH50A]: '-both50a',
  [ALFWORLD_R450_BOTH50B]: '-both50b',
  [ALFWORLD_R450_BOTH60B]: '-both60b',
  [ALFWORLD_R450_PLAIN50D]: '-plain50d',
  [ALFWORLD_R452]: '-sham',
  [ALFWORLD_R453]: '-filler',
  [ALFWORLD_R454_POISON]: '-poison',
  [ALFWORLD_R454_POISONCAL]: '-poisoncal',
  [ALFWORLD_R454_CAL]: '-cal',
  [ALFWORLD_R455_WRONG]: '-wrongrules',
  [ALFWORLD_R455_POISON2]: '-poison2',
  [ALFWORLD_R455_POISON4]: '-poison4',
  [ALFWORLD_R456_PACKS]: '-packsnav',
  [ALFWORLD_R457_POISON5]: '-poison5',
  [ALFWORLD_R457_POISON6]: '-poison6',
  [ALFWORLD_R457_POISON7]: '-poison7',
  [ALFWORLD_R458_SEEN4]: '-seen4',
  [ALFWORLD_R458_UNSEEN3]: '-unseen3',
  [ALFWORLD_R459_RECALL2]: '-recall2',
  [ALFWORLD_R460_POISON8]: '-poison8',
  [ALFWORLD_R460_POISON10]: '-poison10',
  [ALFWORLD_R460_POISON13]: '-poison13',
  [ALFWORLD_R461_K3]: '-k3',
  [ALFWORLD_R461_K4]: '-k4',
  [ALFWORLD_R462_POISON9]: '-poison9',
  [ALFWORLD_R462_POISON11]: '-poison11',
  [ALFWORLD_R462_POISON12]: '-poison12',
  [ALFWORLD_R462_POISON10REP]: '-poison10rep',
  [ALFWORLD_R463_MINUS6]: '-minus6',
  [ALFWORLD_R463_MINUS2]: '-minus2',
  [ALFWORLD_R464_POISON9REP]: '-poison9rep',
  [ALFWORLD_R465_NORETRY50]: '-noretry50',
  [ALFWORLD_R465_NORETRY40]: '-noretry40',
  [ALFWORLD_R465_MINUS2_40]: '-minus2-40',
  [ALFWORLD_R465_SEEN4_40]: '-seen4-40',
  [ALFWORLD_R465_POISON9_40]: '-poison9-40',
  [ALFWORLD_R466_NORETRY]: '-noretry-50',
  [ALFWORLD_R466_MINUS2]: '-minus2-50',
  [ALFWORLD_R466_SEVEN]: '-seven-50',
  [ALFWORLD_R466_HEADTOHEAD]: '-headtohead',
  [ALFWORLD_R467_NORETRY]: '-lo-noretry-50',
  [ALFWORLD_R467_NOPUT]: '-lo-noput-50',
  [ALFWORLD_R467_NOSEARCH]: '-lo-nosearch-50',
  [ALFWORLD_R467_NONAV]: '-lo-nonav-50',
  [ALFWORLD_R467_HEADTOHEAD]: '-lo-headtohead',
  [ALFWORLD_R468_NONAV]: '-reg-nonav-50',
  [ALFWORLD_R468_NORETRY]: '-reg-noretry-50',
  [ALFWORLD_R468_INCUMBENT]: '-reg-incumbent-50',
  [ALFWORLD_R468_HEADTOHEAD]: '-reg-headtohead',
  [ALFWORLD_R469_SEEN]: '-split-seen-50',
  [ALFWORLD_R469_HELDOUT]: '-split-heldout-50',
  [ALFWORLD_R469_HEADTOHEAD]: '-split-headtohead',
};

function buildAlfworld(entries: readonly { readonly path: string; readonly raw: unknown }[], sources: MatrixSource[]): ContrastInput[] {
  const parsed: AlfEntry[] = [];
  const arms = new Set<string>();
  let sample = 0;
  let seed = 0;
  for (const entry of entries) {
    const doc = asObject(entry.raw, entry.path) as unknown as AlfDoc;
    const bill = asObject(doc.bill, `${entry.path}: bill`) as AlfDoc['bill'];
    const usd = finiteNum(bill.usd, `${entry.path}: bill.usd`);
    if (usd < 0) fail(`${entry.path}: bill.usd must be non-negative`);
    const calls = wholeNumber(bill.calls, `${entry.path}: bill.calls`);
    if (!Array.isArray(doc.readings) || doc.readings.length === 0) {
      fail(`${entry.path}: readings must be a non-empty list`);
    }
    const statedModels = new Set<string>();
    for (const item of doc.readings) {
      const reading = asObject(item, `${entry.path}: reading`) as unknown as AlfReading;
      if (reading.model !== undefined) {
        if (typeof reading.model !== 'string' || reading.model.trim() === '') {
          fail(`${entry.path}: a reading carries an empty model`);
        }
        statedModels.add(reading.model);
      }
    }
    if (statedModels.size > 1) {
      fail(`${entry.path}: the readings disagree about their model (${[...statedModels].join(', ')})`);
    }
    const legacyModel = entry.path === ALFWORLD_R186 || entry.path === ALFWORLD_R188 ? 'deepseek-flash' : null;
    const entryModel = statedModels.size === 1 ? ([...statedModels][0] as string) : legacyModel;
    if (entryModel === null) fail(`${entry.path}: the readings carry no model and the path has no legacy default`);
    const readings: AlfReading[] = [];
    const seenPairs = new Set<string>();
    // R426 ran one section (134 held-out games) instead of the two-section 274; a section is its own sample,
    // and it is the only entry allowed to carry a different denominator.
    const singleSection = SINGLE_SECTION.has(entry.path);
    let entrySample = 0;
    for (const item of doc.readings) {
      const reading = asObject(item, `${entry.path}: reading`) as unknown as AlfReading;
      const treatment = reading.treatment;
      const control = reading.control;
      if (typeof treatment !== 'string' || treatment.trim() === '') fail(`${entry.path}: treatment must be a non-empty string`);
      if (typeof control !== 'string' || control.trim() === '') fail(`${entry.path}: control must be a non-empty string`);
      if (treatment === control) fail(`${entry.path}: treatment and control must differ`);
      const games = positiveInt(reading.games, `${entry.path}: games`);
      if (singleSection) {
        if (entrySample === 0) entrySample = games;
        if (games !== entrySample) fail(`${entry.path}: games ${String(games)} disagrees with ${String(entrySample)}`);
      } else {
        if (sample === 0) sample = games;
        if (games !== sample) fail(`${entry.path}: games ${String(games)} disagrees with ${String(sample)}`);
      }
      const wins = asObject(reading.wins, `${entry.path}: wins`) as Record<string, number>;
      const rate = asObject(reading.rate, `${entry.path}: rate`) as Record<string, number>;
      const winT = wholeNumber(wins[treatment], `${entry.path}: wins[treatment]`);
      const winC = wholeNumber(wins[control], `${entry.path}: wins[control]`);
      if (winT > games || winC > games) fail(`${entry.path}: wins exceed games`);
      for (const [arm, winsCount] of [
        [treatment, winT],
        [control, winC],
      ] as const) {
        const stated = finiteNum(rate[arm], `${entry.path}: rate[${arm}]`);
        if (stated < 0 || stated > 1) fail(`${entry.path}: rate[${arm}] must be in [0, 1]`);
        if (Math.abs(stated - winsCount / games) > 0.00005) {
          fail(`${entry.path}: rate[${arm}] disagrees with wins over games`);
        }
      }
      const paired = asObject(reading.paired, `${entry.path}: paired`) as AlfReading['paired'] & Record<string, unknown>;
      const delta = finiteNum(paired.delta, `${entry.path}: paired.delta`);
      const ciLow = finiteNum(paired.ci_low, `${entry.path}: paired.ci_low`);
      const ciHigh = finiteNum(paired.ci_high, `${entry.path}: paired.ci_high`);
      const p = finiteNum(paired.p_two_sided, `${entry.path}: paired.p_two_sided`);
      const pairedSeed = wholeNumber(paired.seed, `${entry.path}: paired.seed`);
      if (seed === 0) seed = pairedSeed;
      if (pairedSeed !== seed) fail(`${entry.path}: paired.seed ${String(pairedSeed)} disagrees with ${String(seed)}`);
      if (p < 0 || p > 1) fail(`${entry.path}: paired.p_two_sided must be in [0, 1]`);
      if (ciLow > ciHigh) fail(`${entry.path}: paired.ci_low exceeds paired.ci_high`);
      if (delta < ciLow || delta > ciHigh) fail(`${entry.path}: paired interval does not contain its delta`);
      if (Math.abs(delta - (winT / games - winC / games)) > 0.00005) {
        fail(`${entry.path}: paired.delta disagrees with the win rates`);
      }
      const mde = finiteNum(reading.mde, `${entry.path}: mde`);
      if (mde <= 0 || mde > 1) fail(`${entry.path}: mde must be in (0, 1]`);
      const discordant = asObject(reading.discordant, `${entry.path}: discordant`) as AlfReading['discordant'];
      const total = wholeNumber(discordant.total, `${entry.path}: discordant.total`);
      const treatmentOnly = wholeNumber(discordant.treatment_only, `${entry.path}: discordant.treatment_only`);
      const controlOnly = wholeNumber(discordant.control_only, `${entry.path}: discordant.control_only`);
      if (treatmentOnly + controlOnly !== total) {
        fail(`${entry.path}: discordant parts do not sum to total`);
      }
      if (total > games) fail(`${entry.path}: discordant total exceeds games`);
      seenPairs.add(`${treatment}->${control}`);
      arms.add(treatment);
      arms.add(control);
      readings.push({ ...reading, wins, rate, paired, discordant });
    }
    for (const required of ALFWORLD_REQUIRED[entry.path] ?? []) {
      if (!seenPairs.has(required)) fail(`${entry.path}: missing registered comparison '${required}'`);
    }
    const entryGames = singleSection ? entrySample : sample;
    parsed.push({ path: entry.path, cost: costLine(usd, calls, entryGames), model: entryModel, sample: entryGames, readings });
  }
  if (sample === 0) fail('ALFWorld readings carry no games');

  const cards = new Map<string, HarnessCard>();
  // R429 shares R427's model and sample but not its bank, so it gets its own card: a card keyed only on
  // model and sample would hand the aligned reading the R427 command.
  const cardKey = (entry: AlfEntry): string => {
    const token = ALFWORLD_CARD_TOKENS[entry.path];
    return token === undefined
      ? `${entry.model}|${String(entry.sample)}`
      : `${entry.model}|${String(entry.sample)}|${token}`;
  };
  for (const entry of parsed) {
    if (cards.has(cardKey(entry))) continue;
    cards.set(
      cardKey(entry),
      harnessCard({
        lane: 'alfworld',
        benchmark: 'ALFWorld json_2.1.1',
        datasetVersion: 'json_2.1.1',
        split: SEEN_SECTION.has(entry.path)
          ? `eval_in_distribution valid_seen (${String(entry.sample)} games)`
          : SINGLE_SECTION.has(entry.path)
            ? `eval_out_of_distribution valid_unseen (${String(entry.sample)} games)`
            : `valid_seen 140 + valid_unseen 134 (${String(entry.sample)} games)`,
        sample: entry.sample,
        arms: [...arms].sort(),
        model: entry.model,
        promptVersion: 'ExpeL prompts/alfworld.py@2b2093ef',
        scorer: { kind: 'execution', version: 'json_2.1.1' },
        sampling: { temperature: 0, seed, trials: 1, k: null },
        memoryLayer: 'microglia rule bank (rendered whole per episode)',
        command:
          ALFWORLD_COMMANDS[entry.path] ??
          (entry.model === 'deepseek-flash' ? ALFWORLD_COMMAND : ALFWORLD_PRO_COMMAND),
      }),
    );
  }

  const slug = (arm: string): string => arm.replace(/^always-in@/, '').replace(/@/g, '-');
  const contrasts: ContrastInput[] = [];
  for (const entry of parsed) {
    sources.push({ path: entry.path, cost: entry.cost });
    for (const reading of entry.readings) {
      const games = reading.games;
      const winT = reading.wins[reading.treatment] as number;
      const winC = reading.wins[reading.control] as number;
      const deltaPp = pp(reading.paired.delta);
      const ciLowPp = pp(reading.paired.ci_low);
      const ciHighPp = pp(reading.paired.ci_high);
      const mdePp = pp(reading.mde);
      const verdict = pairedVerdict({
        deltaPp,
        p: reading.paired.p_two_sided,
        paired: games,
        servedPacks: games,
        detectablePp: mdePp,
        ciHighPp,
      }).state;
      const baseId = `alfworld/${slug(reading.treatment)}-vs-${slug(reading.control)}`;
      contrasts.push({
        // R429 reuses R427's model and arms with a different bank (distilled on pro's own pass), so its
        // id carries `-aligned`: two rows with one id would collide in the matrix. R434 re-runs the R430
        // anchor beside the packs arm in one matrix that also carries R430, so its rows carry `-packs`.
        // R436 re-distils the R430 pass's own 69 wins into a compact bank and pairs it with its own control,
        // so its row reuses the flash arms without colliding with R426's row: `-samepool`. R437 unions a
        // second flash pass with the same retained slices, so its row carries `-union`.
        id:
          ALFWORLD_ID_SUFFIXES[entry.path] !== undefined
            ? `${baseId}@${entry.model}${ALFWORLD_ID_SUFFIXES[entry.path] as string}`
            : entry.model === 'deepseek-flash' && entry.path !== ALFWORLD_R434
              ? baseId
              : `${baseId}@${entry.model}`,
        lane: 'alfworld',
        model: entry.model,
        contrast: `${reading.treatment} vs ${reading.control}`,
        metric: 'success@1',
        baselineArm: reading.control,
        candidateArm: reading.treatment,
        baselineAccuracy: winC / games,
        candidateAccuracy: winT / games,
        deltaPp,
        ciLowPp,
        ciHighPp,
        p: reading.paired.p_two_sided,
        mdePp,
        verdict,
        cost: entry.cost,
        card: cards.get(cardKey(entry)) as HarnessCard,
        rawTrajectoryRef: entry.path,
      });
    }
  }
  return contrasts;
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
  const birdFullRaw = readJson(BIRD_FULL_PATH);
  const birdFullContrasts = buildBirdFull(birdFullRaw, sources);
  const alfworldRaw = [
    { path: ALFWORLD_R186, raw: readJson(ALFWORLD_R186) },
    { path: ALFWORLD_R188, raw: readJson(ALFWORLD_R188) },
  ];
  // R319's record stays byte-reproducible; R324 is the same matrix plus the R323 cross-backbone
  // reading on deepseek-v4-pro (its own Harness Card and the fourth ALFWorld contrast). R381 is
  // R324 plus the six lane arm rows the memory and lane dispatch records now support, with no gaps.
  // R427 adds the distilled bank's deepseek-v4-pro reading on the same 134 held-out games R426 used.
  // R429 adds the pro-aligned distillation: the bank from deepseek-v4-pro's own valid_seen pass, scored
  // on the same 134 held-out games, with its own card and contrast.
  if (
    name === R324_RECORD ||
    name === R381_RECORD ||
    name === R426_RECORD ||
    name === R427_RECORD ||
    name === R429_RECORD ||
    name === R430_RECORD ||
    name === R434_RECORD ||
    name === R436_RECORD ||
    name === R437_RECORD ||
    name === R438_RECORD ||
    name === R439_RECORD ||
    name === R440_RECORD || name === R441_RECORD || name === R442_RECORD || name === R443_RECORD || name === R444_RECORD || name === R445_RECORD || name === R446_RECORD || name === R447_RECORD || name === R448_RECORD || name === R449_RECORD || name === R450_RECORD || name === R452_RECORD || name === R453_RECORD || name === R454_RECORD || name === R455_RECORD || name === R456_RECORD || name === R457_RECORD || name === R458_RECORD || name === R459_RECORD || name === R460_RECORD || name === R461_RECORD || name === R462_RECORD || name === R463_RECORD || name === R464_RECORD || name === R465_RECORD || name === R466_RECORD || name === R467_RECORD || name === R468_RECORD || name === R469_RECORD
  ) {
    alfworldRaw.push({ path: ALFWORLD_R323, raw: readJson(ALFWORLD_R323) });
  }
  if (
    name === R426_RECORD ||
    name === R427_RECORD ||
    name === R429_RECORD ||
    name === R430_RECORD ||
    name === R434_RECORD ||
    name === R436_RECORD ||
    name === R437_RECORD ||
    name === R438_RECORD ||
    name === R439_RECORD ||
    name === R440_RECORD || name === R441_RECORD || name === R442_RECORD || name === R443_RECORD || name === R444_RECORD || name === R445_RECORD || name === R446_RECORD || name === R447_RECORD || name === R448_RECORD || name === R449_RECORD || name === R450_RECORD || name === R452_RECORD || name === R453_RECORD || name === R454_RECORD || name === R455_RECORD || name === R456_RECORD || name === R457_RECORD || name === R458_RECORD || name === R459_RECORD || name === R460_RECORD || name === R461_RECORD || name === R462_RECORD || name === R463_RECORD || name === R464_RECORD || name === R465_RECORD || name === R466_RECORD || name === R467_RECORD || name === R468_RECORD || name === R469_RECORD
  ) {
    alfworldRaw.push({ path: ALFWORLD_R426, raw: readJson(ALFWORLD_R426) });
  }
  if (name === R427_RECORD || name === R429_RECORD || name === R430_RECORD || name === R434_RECORD || name === R436_RECORD || name === R437_RECORD || name === R438_RECORD || name === R439_RECORD || name === R440_RECORD || name === R441_RECORD || name === R442_RECORD || name === R443_RECORD || name === R444_RECORD || name === R445_RECORD || name === R446_RECORD || name === R447_RECORD || name === R448_RECORD || name === R449_RECORD || name === R450_RECORD || name === R452_RECORD || name === R453_RECORD || name === R454_RECORD || name === R455_RECORD || name === R456_RECORD || name === R457_RECORD || name === R458_RECORD || name === R459_RECORD || name === R460_RECORD || name === R461_RECORD || name === R462_RECORD || name === R463_RECORD || name === R464_RECORD || name === R465_RECORD || name === R466_RECORD || name === R467_RECORD || name === R468_RECORD || name === R469_RECORD) {
    alfworldRaw.push({ path: ALFWORLD_R427, raw: readJson(ALFWORLD_R427) });
  }
  if (name === R429_RECORD || name === R430_RECORD || name === R434_RECORD || name === R436_RECORD || name === R437_RECORD || name === R438_RECORD || name === R439_RECORD || name === R440_RECORD || name === R441_RECORD || name === R442_RECORD || name === R443_RECORD || name === R444_RECORD || name === R445_RECORD || name === R446_RECORD || name === R447_RECORD || name === R448_RECORD || name === R449_RECORD || name === R450_RECORD || name === R452_RECORD || name === R453_RECORD || name === R454_RECORD || name === R455_RECORD || name === R456_RECORD || name === R457_RECORD || name === R458_RECORD || name === R459_RECORD || name === R460_RECORD || name === R461_RECORD || name === R462_RECORD || name === R463_RECORD || name === R464_RECORD || name === R465_RECORD || name === R466_RECORD || name === R467_RECORD || name === R468_RECORD || name === R469_RECORD) {
    alfworldRaw.push({ path: ALFWORLD_R429, raw: readJson(ALFWORLD_R429) });
  }
  // R430 adds the episodic bank: winning transcripts retrieved per game by kind on the flash channel.
  if (name === R430_RECORD || name === R434_RECORD || name === R436_RECORD || name === R437_RECORD || name === R438_RECORD || name === R439_RECORD || name === R440_RECORD || name === R441_RECORD || name === R442_RECORD || name === R443_RECORD || name === R444_RECORD || name === R445_RECORD || name === R446_RECORD || name === R447_RECORD || name === R448_RECORD || name === R449_RECORD || name === R450_RECORD || name === R452_RECORD || name === R453_RECORD || name === R454_RECORD || name === R455_RECORD || name === R456_RECORD || name === R457_RECORD || name === R458_RECORD || name === R459_RECORD || name === R460_RECORD || name === R461_RECORD || name === R462_RECORD || name === R463_RECORD || name === R464_RECORD || name === R465_RECORD || name === R466_RECORD || name === R467_RECORD || name === R468_RECORD || name === R469_RECORD) {
    alfworldRaw.push({ path: ALFWORLD_R430, raw: readJson(ALFWORLD_R430) });
  }
  // R434 adds the cortex BM25 pack fixture beside the R430 anchor in one three-arm dispatch.
  if (name === R434_RECORD || name === R436_RECORD || name === R437_RECORD || name === R438_RECORD || name === R439_RECORD || name === R440_RECORD || name === R441_RECORD || name === R442_RECORD || name === R443_RECORD || name === R444_RECORD || name === R445_RECORD || name === R446_RECORD || name === R447_RECORD || name === R448_RECORD || name === R449_RECORD || name === R450_RECORD || name === R452_RECORD || name === R453_RECORD || name === R454_RECORD || name === R455_RECORD || name === R456_RECORD || name === R457_RECORD || name === R458_RECORD || name === R459_RECORD || name === R460_RECORD || name === R461_RECORD || name === R462_RECORD || name === R463_RECORD || name === R464_RECORD || name === R465_RECORD || name === R466_RECORD || name === R467_RECORD || name === R468_RECORD || name === R469_RECORD) {
    alfworldRaw.push({ path: ALFWORLD_R434, raw: readJson(ALFWORLD_R434) });
  }
  // R436 adds the compact bank re-distilled from the R430 pass's own 69 wins, paired with its control.
  if (name === R436_RECORD || name === R437_RECORD || name === R438_RECORD || name === R439_RECORD || name === R440_RECORD || name === R441_RECORD || name === R442_RECORD || name === R443_RECORD || name === R444_RECORD || name === R445_RECORD || name === R446_RECORD || name === R447_RECORD || name === R448_RECORD || name === R449_RECORD || name === R450_RECORD || name === R452_RECORD || name === R453_RECORD || name === R454_RECORD || name === R455_RECORD || name === R456_RECORD || name === R457_RECORD || name === R458_RECORD || name === R459_RECORD || name === R460_RECORD || name === R461_RECORD || name === R462_RECORD || name === R463_RECORD || name === R464_RECORD || name === R465_RECORD || name === R466_RECORD || name === R467_RECORD || name === R468_RECORD || name === R469_RECORD) {
    alfworldRaw.push({ path: ALFWORLD_R436, raw: readJson(ALFWORLD_R436) });
  }
  // R437 adds the bank distilled from two flash passes unioned on the same 140 training games.
  if (name === R437_RECORD || name === R438_RECORD || name === R439_RECORD || name === R440_RECORD || name === R441_RECORD || name === R442_RECORD || name === R443_RECORD || name === R444_RECORD || name === R445_RECORD || name === R446_RECORD || name === R447_RECORD || name === R448_RECORD || name === R449_RECORD || name === R450_RECORD || name === R452_RECORD || name === R453_RECORD || name === R454_RECORD || name === R455_RECORD || name === R456_RECORD || name === R457_RECORD || name === R458_RECORD || name === R459_RECORD || name === R460_RECORD || name === R461_RECORD || name === R462_RECORD || name === R463_RECORD || name === R464_RECORD || name === R465_RECORD || name === R466_RECORD || name === R467_RECORD || name === R468_RECORD || name === R469_RECORD) {
    alfworldRaw.push({ path: ALFWORLD_R437, raw: readJson(ALFWORLD_R437) });
  }
  // R438 adds the single-rule ablation of the union bank with its move fallback removed.
  if (name === R438_RECORD || name === R439_RECORD || name === R440_RECORD || name === R441_RECORD || name === R442_RECORD || name === R443_RECORD || name === R444_RECORD || name === R445_RECORD || name === R446_RECORD || name === R447_RECORD || name === R448_RECORD || name === R449_RECORD || name === R450_RECORD || name === R452_RECORD || name === R453_RECORD || name === R454_RECORD || name === R455_RECORD || name === R456_RECORD || name === R457_RECORD || name === R458_RECORD || name === R459_RECORD || name === R460_RECORD || name === R461_RECORD || name === R462_RECORD || name === R463_RECORD || name === R464_RECORD || name === R465_RECORD || name === R466_RECORD || name === R467_RECORD || name === R468_RECORD || name === R469_RECORD) {
    alfworldRaw.push({ path: ALFWORLD_R438, raw: readJson(ALFWORLD_R438) });
  }
  // R439 adds the one-rule confirmation: entry 4 of R437's union bank alone (the move fallback).
  if (name === R439_RECORD || name === R440_RECORD || name === R441_RECORD || name === R442_RECORD || name === R443_RECORD || name === R444_RECORD || name === R445_RECORD || name === R446_RECORD || name === R447_RECORD || name === R448_RECORD || name === R449_RECORD || name === R450_RECORD || name === R452_RECORD || name === R453_RECORD || name === R454_RECORD || name === R455_RECORD || name === R456_RECORD || name === R457_RECORD || name === R458_RECORD || name === R459_RECORD || name === R460_RECORD || name === R461_RECORD || name === R462_RECORD || name === R463_RECORD || name === R464_RECORD || name === R465_RECORD || name === R466_RECORD || name === R467_RECORD || name === R468_RECORD || name === R469_RECORD) {
    alfworldRaw.push({ path: ALFWORLD_R439, raw: readJson(ALFWORLD_R439) });
  }
  // R440 adds the failure-contrast bank distilled with ExpeL's compare prompt over kind-matched pairs.
  if (name === R440_RECORD || name === R441_RECORD || name === R442_RECORD || name === R443_RECORD || name === R444_RECORD || name === R445_RECORD || name === R446_RECORD || name === R447_RECORD || name === R448_RECORD || name === R449_RECORD || name === R450_RECORD || name === R452_RECORD || name === R453_RECORD || name === R454_RECORD || name === R455_RECORD || name === R456_RECORD || name === R457_RECORD || name === R458_RECORD || name === R459_RECORD || name === R460_RECORD || name === R461_RECORD || name === R462_RECORD || name === R463_RECORD || name === R464_RECORD || name === R465_RECORD || name === R466_RECORD || name === R467_RECORD || name === R468_RECORD || name === R469_RECORD) {
    alfworldRaw.push({ path: ALFWORLD_R440, raw: readJson(ALFWORLD_R440) });
  }
  // R441 adds the seeded refinement of R437's union bank on the puttwo residual failures.
  if (name === R441_RECORD || name === R442_RECORD || name === R443_RECORD || name === R444_RECORD || name === R445_RECORD || name === R446_RECORD || name === R447_RECORD || name === R448_RECORD || name === R449_RECORD || name === R450_RECORD || name === R452_RECORD || name === R453_RECORD || name === R454_RECORD || name === R455_RECORD || name === R456_RECORD || name === R457_RECORD || name === R458_RECORD || name === R459_RECORD || name === R460_RECORD || name === R461_RECORD || name === R462_RECORD || name === R463_RECORD || name === R464_RECORD || name === R465_RECORD || name === R466_RECORD || name === R467_RECORD || name === R468_RECORD || name === R469_RECORD) {
    alfworldRaw.push({ path: ALFWORLD_R441, raw: readJson(ALFWORLD_R441) });
  }
  // R442 adds the vote-budget cull of the seeded bank to its six highest-vote entries.
  if (name === R442_RECORD || name === R443_RECORD || name === R444_RECORD || name === R445_RECORD || name === R446_RECORD || name === R447_RECORD || name === R448_RECORD || name === R449_RECORD || name === R450_RECORD || name === R452_RECORD || name === R453_RECORD || name === R454_RECORD || name === R455_RECORD || name === R456_RECORD || name === R457_RECORD || name === R458_RECORD || name === R459_RECORD || name === R460_RECORD || name === R461_RECORD || name === R462_RECORD || name === R463_RECORD || name === R464_RECORD || name === R465_RECORD || name === R466_RECORD || name === R467_RECORD || name === R468_RECORD || name === R469_RECORD) {
    alfworldRaw.push({ path: ALFWORLD_R442, raw: readJson(ALFWORLD_R442) });
  }
  // R443 adds the three task-phase restores of the twelve rules R442 dropped.
  if (name === R443_RECORD || name === R444_RECORD || name === R445_RECORD || name === R446_RECORD || name === R447_RECORD || name === R448_RECORD || name === R449_RECORD || name === R450_RECORD || name === R452_RECORD || name === R453_RECORD || name === R454_RECORD || name === R455_RECORD || name === R456_RECORD || name === R457_RECORD || name === R458_RECORD || name === R459_RECORD || name === R460_RECORD || name === R461_RECORD || name === R462_RECORD || name === R463_RECORD || name === R464_RECORD || name === R465_RECORD || name === R466_RECORD || name === R467_RECORD || name === R468_RECORD || name === R469_RECORD) {
    alfworldRaw.push({ path: ALFWORLD_R443_TAKE, raw: readJson(ALFWORLD_R443_TAKE) });
    alfworldRaw.push({ path: ALFWORLD_R443_PLACE, raw: readJson(ALFWORLD_R443_PLACE) });
    alfworldRaw.push({ path: ALFWORLD_R443_NAVIGATE, raw: readJson(ALFWORLD_R443_NAVIGATE) });
  }
  // R444 adds the navigate reproduction and the puttwo-seeded refinement of the seven-rule bank.
  if (name === R444_RECORD || name === R445_RECORD || name === R446_RECORD || name === R447_RECORD || name === R448_RECORD || name === R449_RECORD || name === R450_RECORD || name === R452_RECORD || name === R453_RECORD || name === R454_RECORD || name === R455_RECORD || name === R456_RECORD || name === R457_RECORD || name === R458_RECORD || name === R459_RECORD || name === R460_RECORD || name === R461_RECORD || name === R462_RECORD || name === R463_RECORD || name === R464_RECORD || name === R465_RECORD || name === R466_RECORD || name === R467_RECORD || name === R468_RECORD || name === R469_RECORD) {
    alfworldRaw.push({ path: ALFWORLD_R444_REPRO, raw: readJson(ALFWORLD_R444_REPRO) });
    alfworldRaw.push({ path: ALFWORLD_R444_REFINE, raw: readJson(ALFWORLD_R444_REFINE) });
  }
  // R445 adds the single-change ablation of the R444b refined bank: four leave-one-out cells and the
  // one-word revert, each a standalone sweep beside its own control.
  if (name === R445_RECORD || name === R446_RECORD || name === R447_RECORD || name === R448_RECORD || name === R449_RECORD || name === R450_RECORD || name === R452_RECORD || name === R453_RECORD || name === R454_RECORD || name === R455_RECORD || name === R456_RECORD || name === R457_RECORD || name === R458_RECORD || name === R459_RECORD || name === R460_RECORD || name === R461_RECORD || name === R462_RECORD || name === R463_RECORD || name === R464_RECORD || name === R465_RECORD || name === R466_RECORD || name === R467_RECORD || name === R468_RECORD || name === R469_RECORD) {
    alfworldRaw.push({ path: ALFWORLD_R445_LOO_ALTVERB, raw: readJson(ALFWORLD_R445_LOO_ALTVERB) });
    alfworldRaw.push({ path: ALFWORLD_R445_LOO_VERIFY, raw: readJson(ALFWORLD_R445_LOO_VERIFY) });
    alfworldRaw.push({ path: ALFWORLD_R445_LOO_FIRSTRECEP, raw: readJson(ALFWORLD_R445_LOO_FIRSTRECEP) });
    alfworldRaw.push({ path: ALFWORLD_R445_LOO_MULTIINST, raw: readJson(ALFWORLD_R445_LOO_MULTIINST) });
    alfworldRaw.push({ path: ALFWORLD_R445_WORDONE, raw: readJson(ALFWORLD_R445_WORDONE) });
  }
  // R446 adds the two shorter packs of the seven-rule navigate bank: the kind-gated bank (entries 1, 4
  // and 5 tagged, the gate on) and the three-rule placement-and-budget minimal bank.
  if (name === R446_RECORD || name === R447_RECORD || name === R448_RECORD || name === R449_RECORD || name === R450_RECORD || name === R452_RECORD || name === R453_RECORD || name === R454_RECORD || name === R455_RECORD || name === R456_RECORD || name === R457_RECORD || name === R458_RECORD || name === R459_RECORD || name === R460_RECORD || name === R461_RECORD || name === R462_RECORD || name === R463_RECORD || name === R464_RECORD || name === R465_RECORD || name === R466_RECORD || name === R467_RECORD || name === R468_RECORD || name === R469_RECORD) {
    alfworldRaw.push({ path: ALFWORLD_R446_GATEKIND, raw: readJson(ALFWORLD_R446_GATEKIND) });
    alfworldRaw.push({ path: ALFWORLD_R446_MINIMAL3, raw: readJson(ALFWORLD_R446_MINIMAL3) });
  }
  // R447 adds the corrected kind boundary and the state-conditioned repair on the seven-rule frontier.
  if (name === R447_RECORD || name === R448_RECORD || name === R449_RECORD || name === R450_RECORD || name === R452_RECORD || name === R453_RECORD || name === R454_RECORD || name === R455_RECORD || name === R456_RECORD || name === R457_RECORD || name === R458_RECORD || name === R459_RECORD || name === R460_RECORD || name === R461_RECORD || name === R462_RECORD || name === R463_RECORD || name === R464_RECORD || name === R465_RECORD || name === R466_RECORD || name === R467_RECORD || name === R468_RECORD || name === R469_RECORD) {
    alfworldRaw.push({ path: ALFWORLD_R447_KINDFIX, raw: readJson(ALFWORLD_R447_KINDFIX) });
    alfworldRaw.push({ path: ALFWORLD_R447_STATEPAIR, raw: readJson(ALFWORLD_R447_STATEPAIR) });
  }
  // R448 adds the four repair levels of the 2x4 grid over the same seven-rule navigate bank.
  if (name === R448_RECORD || name === R449_RECORD || name === R450_RECORD || name === R452_RECORD || name === R453_RECORD || name === R454_RECORD || name === R455_RECORD || name === R456_RECORD || name === R457_RECORD || name === R458_RECORD || name === R459_RECORD || name === R460_RECORD || name === R461_RECORD || name === R462_RECORD || name === R463_RECORD || name === R464_RECORD || name === R465_RECORD || name === R466_RECORD || name === R467_RECORD || name === R468_RECORD || name === R469_RECORD) {
    alfworldRaw.push({ path: ALFWORLD_R448_PLAIN, raw: readJson(ALFWORLD_R448_PLAIN) });
    alfworldRaw.push({ path: ALFWORLD_R448_GUARD, raw: readJson(ALFWORLD_R448_GUARD) });
    alfworldRaw.push({ path: ALFWORLD_R448_LEDGER, raw: readJson(ALFWORLD_R448_LEDGER) });
    alfworldRaw.push({ path: ALFWORLD_R448_BOTH, raw: readJson(ALFWORLD_R448_BOTH) });
  }
  // R449 adds the boundary-aware card and the two cap-60 cells of the seven-rule navigate bank.
  if (name === R449_RECORD || name === R450_RECORD || name === R452_RECORD || name === R453_RECORD || name === R454_RECORD || name === R455_RECORD || name === R456_RECORD || name === R457_RECORD || name === R458_RECORD || name === R459_RECORD || name === R460_RECORD || name === R461_RECORD || name === R462_RECORD || name === R463_RECORD || name === R464_RECORD || name === R465_RECORD || name === R466_RECORD || name === R467_RECORD || name === R468_RECORD || name === R469_RECORD) {
    alfworldRaw.push({ path: ALFWORLD_R449_BOUNDARY, raw: readJson(ALFWORLD_R449_BOUNDARY) });
    alfworldRaw.push({ path: ALFWORLD_R449_CAP60, raw: readJson(ALFWORLD_R449_CAP60) });
    alfworldRaw.push({ path: ALFWORLD_R449_BOTH60, raw: readJson(ALFWORLD_R449_BOTH60) });
  }
  // R450 adds the two fresh cap-50 draws of the repaired cell, its second cap-60 draw and the fourth
  // plain cap-50 draw.
  if (name === R450_RECORD || name === R452_RECORD || name === R453_RECORD || name === R454_RECORD || name === R455_RECORD || name === R456_RECORD || name === R457_RECORD || name === R458_RECORD || name === R459_RECORD || name === R460_RECORD || name === R461_RECORD || name === R462_RECORD || name === R463_RECORD || name === R464_RECORD || name === R465_RECORD || name === R466_RECORD || name === R467_RECORD || name === R468_RECORD || name === R469_RECORD) {
    alfworldRaw.push({ path: ALFWORLD_R450_BOTH50A, raw: readJson(ALFWORLD_R450_BOTH50A) });
    alfworldRaw.push({ path: ALFWORLD_R450_BOTH50B, raw: readJson(ALFWORLD_R450_BOTH50B) });
    alfworldRaw.push({ path: ALFWORLD_R450_BOTH60B, raw: readJson(ALFWORLD_R450_BOTH60B) });
    alfworldRaw.push({ path: ALFWORLD_R450_PLAIN50D, raw: readJson(ALFWORLD_R450_PLAIN50D) });
  }
  // R452 adds the sham control: the same seven rules permuted, beside their control and the bank intact.
  if (name === R452_RECORD || name === R453_RECORD || name === R454_RECORD || name === R455_RECORD || name === R456_RECORD || name === R457_RECORD || name === R458_RECORD || name === R459_RECORD || name === R460_RECORD || name === R461_RECORD || name === R462_RECORD || name === R463_RECORD || name === R464_RECORD || name === R465_RECORD || name === R466_RECORD || name === R467_RECORD || name === R468_RECORD || name === R469_RECORD) {
    alfworldRaw.push({ path: ALFWORLD_R452, raw: readJson(ALFWORLD_R452) });
  }
  // R453 adds the filler control: the same seven entries in a task-agnostic vocabulary, beside the bank
  // intact and its control.
  if (name === R453_RECORD || name === R454_RECORD || name === R455_RECORD || name === R456_RECORD || name === R457_RECORD || name === R458_RECORD || name === R459_RECORD || name === R460_RECORD || name === R461_RECORD || name === R462_RECORD || name === R463_RECORD || name === R464_RECORD || name === R465_RECORD || name === R466_RECORD || name === R467_RECORD || name === R468_RECORD || name === R469_RECORD) {
    alfworldRaw.push({ path: ALFWORLD_R453, raw: readJson(ALFWORLD_R453) });
  }
  // R454 adds the wrong-entry poison, the poison under a hint-calibration preamble, and the preamble alone.
  if (name === R454_RECORD || name === R455_RECORD || name === R456_RECORD || name === R457_RECORD || name === R458_RECORD || name === R459_RECORD || name === R460_RECORD || name === R461_RECORD || name === R462_RECORD || name === R463_RECORD || name === R464_RECORD || name === R465_RECORD || name === R466_RECORD || name === R467_RECORD || name === R468_RECORD || name === R469_RECORD) {
    alfworldRaw.push({ path: ALFWORLD_R454_POISON, raw: readJson(ALFWORLD_R454_POISON) });
    alfworldRaw.push({ path: ALFWORLD_R454_POISONCAL, raw: readJson(ALFWORLD_R454_POISONCAL) });
    alfworldRaw.push({ path: ALFWORLD_R454_CAL, raw: readJson(ALFWORLD_R454_CAL) });
  }
  // R455 adds the wholly wrong on-task block and the two wrong-entry dose points.
  if (name === R455_RECORD) {
    alfworldRaw.push({ path: ALFWORLD_R455_WRONG, raw: readJson(ALFWORLD_R455_WRONG) });
    alfworldRaw.push({ path: ALFWORLD_R455_POISON2, raw: readJson(ALFWORLD_R455_POISON2) });
    alfworldRaw.push({ path: ALFWORLD_R455_POISON4, raw: readJson(ALFWORLD_R455_POISON4) });
  }
  // R456 adds cortex's single retrieved entry over the kind-tagged sibling of the seven-rule bank.
  if (name === R456_RECORD) {
    alfworldRaw.push({ path: ALFWORLD_R456_PACKS, raw: readJson(ALFWORLD_R456_PACKS) });
  }
  // R457 adds the wrong-entry dose points at five, six and seven wrong rules.
  if (name === R457_RECORD) {
    alfworldRaw.push({ path: ALFWORLD_R457_POISON5, raw: readJson(ALFWORLD_R457_POISON5) });
    alfworldRaw.push({ path: ALFWORLD_R457_POISON6, raw: readJson(ALFWORLD_R457_POISON6) });
    alfworldRaw.push({ path: ALFWORLD_R457_POISON7, raw: readJson(ALFWORLD_R457_POISON7) });
  }
  // R458 adds the two halves of the lexical-visibility partition: the four entries BM25 returns, the three
  // it never returns.
  if (name === R458_RECORD) {
    alfworldRaw.push({ path: ALFWORLD_R458_SEEN4, raw: readJson(ALFWORLD_R458_SEEN4) });
    alfworldRaw.push({ path: ALFWORLD_R458_UNSEEN3, raw: readJson(ALFWORLD_R458_UNSEEN3) });
  }
  // R459 adds cortex's BM25 at width two: the ranked fixture's two entries per game, one reading.
  if (name === R459_RECORD) {
    alfworldRaw.push({ path: ALFWORLD_R459_RECALL2, raw: readJson(ALFWORLD_R459_RECALL2) });
  }
  // R460 adds the wrong-entry dose beyond parity: eight, ten and thirteen wrong rules.
  if (name === R460_RECORD) {
    alfworldRaw.push({ path: ALFWORLD_R460_POISON8, raw: readJson(ALFWORLD_R460_POISON8) });
    alfworldRaw.push({ path: ALFWORLD_R460_POISON10, raw: readJson(ALFWORLD_R460_POISON10) });
    alfworldRaw.push({ path: ALFWORLD_R460_POISON13, raw: readJson(ALFWORLD_R460_POISON13) });
  }
  // R461 adds cortex's BM25 at width three and four: three and four entries per game, the same store.
  if (name === R461_RECORD) {
    alfworldRaw.push({ path: ALFWORLD_R461_K3, raw: readJson(ALFWORLD_R461_K3) });
    alfworldRaw.push({ path: ALFWORLD_R461_K4, raw: readJson(ALFWORLD_R461_K4) });
  }
  // R462 adds the wrong-entry dose around the ten-wrong dip and a replicate of the ten-wrong cell.
  if (name === R462_RECORD) {
    alfworldRaw.push({ path: ALFWORLD_R462_POISON9, raw: readJson(ALFWORLD_R462_POISON9) });
    alfworldRaw.push({ path: ALFWORLD_R462_POISON11, raw: readJson(ALFWORLD_R462_POISON11) });
    alfworldRaw.push({ path: ALFWORLD_R462_POISON12, raw: readJson(ALFWORLD_R462_POISON12) });
    alfworldRaw.push({ path: ALFWORLD_R462_POISON10REP, raw: readJson(ALFWORLD_R462_POISON10REP) });
  }
  // R463 ablates the four visible navigate rules by one entry: the 0/3 swap and the failure-diagnosis drop.
  if (name === R463_RECORD) {
    alfworldRaw.push({ path: ALFWORLD_R463_MINUS6, raw: readJson(ALFWORLD_R463_MINUS6) });
    alfworldRaw.push({ path: ALFWORLD_R463_MINUS2, raw: readJson(ALFWORLD_R463_MINUS2) });
  }
  // R464 replicates the nine-wrong dose on the unchanged R462 bank.
  if (name === R464_RECORD) {
    alfworldRaw.push({ path: ALFWORLD_R464_POISON9REP, raw: readJson(ALFWORLD_R464_POISON9REP) });
  }
  // R465 rewrites the retry clause of the minus2 triple and reads the budget floor at cap 40.
  if (name === R465_RECORD) {
    alfworldRaw.push({ path: ALFWORLD_R465_NORETRY50, raw: readJson(ALFWORLD_R465_NORETRY50) });
    alfworldRaw.push({ path: ALFWORLD_R465_NORETRY40, raw: readJson(ALFWORLD_R465_NORETRY40) });
    alfworldRaw.push({ path: ALFWORLD_R465_MINUS2_40, raw: readJson(ALFWORLD_R465_MINUS2_40) });
    alfworldRaw.push({ path: ALFWORLD_R465_SEEN4_40, raw: readJson(ALFWORLD_R465_SEEN4_40) });
    alfworldRaw.push({ path: ALFWORLD_R465_POISON9_40, raw: readJson(ALFWORLD_R465_POISON9_40) });
  }
  // R466 moves the default question to one window: noretry, minus2, the incumbent and the head-to-head join.
  if (name === R466_RECORD) {
    alfworldRaw.push({ path: ALFWORLD_R466_NORETRY, raw: readJson(ALFWORLD_R466_NORETRY) });
    alfworldRaw.push({ path: ALFWORLD_R466_MINUS2, raw: readJson(ALFWORLD_R466_MINUS2) });
    alfworldRaw.push({ path: ALFWORLD_R466_SEVEN, raw: readJson(ALFWORLD_R466_SEVEN) });
    alfworldRaw.push({ path: ALFWORLD_R466_HEADTOHEAD, raw: readJson(ALFWORLD_R466_HEADTOHEAD) });
  }
  // R467 leaves one entry out of the noretry triple: the three two-entry banks, the third draw and the join.
  if (name === R467_RECORD) {
    alfworldRaw.push({ path: ALFWORLD_R467_NORETRY, raw: readJson(ALFWORLD_R467_NORETRY) });
    alfworldRaw.push({ path: ALFWORLD_R467_NOPUT, raw: readJson(ALFWORLD_R467_NOPUT) });
    alfworldRaw.push({ path: ALFWORLD_R467_NOSEARCH, raw: readJson(ALFWORLD_R467_NOSEARCH) });
    alfworldRaw.push({ path: ALFWORLD_R467_NONAV, raw: readJson(ALFWORLD_R467_NONAV) });
    alfworldRaw.push({ path: ALFWORLD_R467_HEADTOHEAD, raw: readJson(ALFWORLD_R467_HEADTOHEAD) });
  }
  // R468 re-registers the standing default: nonav, noretry, the incumbent and the head-to-head join.
  if (name === R468_RECORD) {
    alfworldRaw.push({ path: ALFWORLD_R468_NONAV, raw: readJson(ALFWORLD_R468_NONAV) });
    alfworldRaw.push({ path: ALFWORLD_R468_NORETRY, raw: readJson(ALFWORLD_R468_NORETRY) });
    alfworldRaw.push({ path: ALFWORLD_R468_INCUMBENT, raw: readJson(ALFWORLD_R468_INCUMBENT) });
    alfworldRaw.push({ path: ALFWORLD_R468_HEADTOHEAD, raw: readJson(ALFWORLD_R468_HEADTOHEAD) });
  }
  // R469 reads a bank grown on `train` on the second split (eval_in_distribution, 140 games) and on the
  // held-out 134, with the held-out cell joined against the standing default nonav.
  if (name === R469_RECORD) {
    alfworldRaw.push({ path: ALFWORLD_R469_SEEN, raw: readJson(ALFWORLD_R469_SEEN) });
    alfworldRaw.push({ path: ALFWORLD_R469_HELDOUT, raw: readJson(ALFWORLD_R469_HELDOUT) });
    alfworldRaw.push({ path: ALFWORLD_R469_HEADTOHEAD, raw: readJson(ALFWORLD_R469_HEADTOHEAD) });
  }
  const alfworldContrasts = buildAlfworld(alfworldRaw, sources);
  const replayRaw = readJson(REPLAY_PATH);
  const dimensions = buildDimensions(replayRaw);
  const laneArms = name === R381_RECORD || name === R426_RECORD || name === R427_RECORD || name === R429_RECORD || name === R430_RECORD || name === R434_RECORD || name === R436_RECORD || name === R437_RECORD || name === R438_RECORD || name === R439_RECORD || name === R440_RECORD || name === R441_RECORD || name === R442_RECORD || name === R443_RECORD || name === R444_RECORD || name === R445_RECORD || name === R446_RECORD || name === R447_RECORD || name === R448_RECORD || name === R449_RECORD || name === R450_RECORD || name === R452_RECORD || name === R453_RECORD || name === R454_RECORD || name === R455_RECORD || name === R456_RECORD || name === R457_RECORD || name === R458_RECORD || name === R459_RECORD || name === R460_RECORD || name === R461_RECORD || name === R462_RECORD || name === R463_RECORD || name === R464_RECORD || name === R465_RECORD || name === R466_RECORD || name === R467_RECORD || name === R468_RECORD || name === R469_RECORD ? LANE_ARMS.map((desc) => buildLaneArm(desc, sources)) : [];
  return buildPublicMatrix({
    id: name,
    command:
      'pnpm eval:public-matrix -- --record ' + name + ' --write',
    sources,
    arms: [...tau.arms, ...laneArms],
    contrasts: [...tau.contrasts, ...birdContrasts, ...birdFullContrasts, ...alfworldContrasts],
    dimensions,
    gaps: name === R381_RECORD || name === R426_RECORD || name === R427_RECORD || name === R429_RECORD || name === R430_RECORD || name === R434_RECORD || name === R436_RECORD || name === R437_RECORD || name === R438_RECORD || name === R439_RECORD || name === R440_RECORD || name === R441_RECORD || name === R442_RECORD || name === R443_RECORD || name === R444_RECORD || name === R445_RECORD || name === R446_RECORD || name === R447_RECORD || name === R448_RECORD || name === R449_RECORD || name === R450_RECORD || name === R452_RECORD || name === R453_RECORD || name === R454_RECORD || name === R455_RECORD || name === R456_RECORD || name === R457_RECORD || name === R458_RECORD || name === R459_RECORD || name === R460_RECORD || name === R461_RECORD || name === R462_RECORD || name === R463_RECORD || name === R464_RECORD || name === R465_RECORD || name === R466_RECORD || name === R467_RECORD || name === R468_RECORD || name === R469_RECORD ? [] : GAPS,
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
