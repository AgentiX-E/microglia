/**
 * The Harness Card and the QCRI nine-item publication gate.
 *
 * A benchmark number is not a fact about the system alone; it is a fact about a system measured
 * by a harness. The Harness Card makes that harness explicit and hashable: lane, benchmark revision,
 * split, arms, model, prompt version, scorer version, judge provenance, sampling, memory layer and
 * the exact command that produced it. `harnessHash` is content-addressed over the card's fields, so
 * two runs that differed in one field — a temperature, a scorer, a split — cannot present the same
 * card, and two runs that agree field for field hash identically.
 *
 * The QCRI checklist (arXiv, *When the Benchmark Measures the Pipeline*) asks every published reading
 * to carry nine items: metric, magnitude, interval, cost, harness, dataset version, scorer version,
 * judge heterogeneity, and a raw trajectory reference. `qcriCheck` grades a reading against all
 * nine and reports each missing or invalid item by name. It is deliberately strict about the interval
 * containing its own point estimate: a reading whose interval does not cover its magnitude is not a
 * coarse reading, it is a reading whose two numbers came from different places.
 *
 * Judge heterogeneity is **marked**, not silently assumed. A benchmark whose judge is the model under
 * test is not refused here — refusing it would hide the most common published setup — but the card
 * says `same-source` in the record and the QCRI report names that mark as present. `assertHeterogeneous`
 * is the separate refusal for callers that need a disjoint judge.
 */
import { hashJson, type Json } from '@agentix-e/microglia/protocol';
import { splitProvider } from './model-id.js';

export const QCRI_FIELDS = [
  'metric',
  'magnitude',
  'interval',
  'cost',
  'harness',
  'datasetVersion',
  'scorerVersion',
  'judgeHeterogeneity',
  'rawTrajectoryRef',
] as const;

export type QcriField = (typeof QCRI_FIELDS)[number];

export const HARNESS_CARD_SCHEMA = 'microglia.harness-card/1';
export const HARNESS_CARD_SCHEMA_V2 = 'microglia.harness-card/2';

/** The scorer version that makes an evaluator digest mandatory on a `/2` card. */
export const EVALUATOR_EVOLUTION_SCORER = 'microglia.evaluator-evolution/1';

export type ScorerRef = {
  readonly kind: string;
  readonly version: string;
};

export type JudgeMark =
  | { readonly kind: 'none' }
  | {
      readonly kind: 'same-source' | 'heterogeneous';
      readonly judgeModel: string;
      readonly judgePromptVersion: string | null;
      readonly targetModel: string;
    };

export type SamplingSpec = {
  /** `null` is the provider default; a number is the value the dispatch asked for. */
  readonly temperature: number | null;
  /** `null` when the lane recorded no seed; an integer is the seed it recorded. */
  readonly seed: number | null;
  readonly trials: number;
  /** The k of pass^k, when the lane reports one. */
  readonly k: number | null;
};

export type HarnessCardInput = {
  readonly lane: string;
  readonly benchmark: string;
  readonly datasetVersion: string;
  readonly split: string;
  readonly sample: number;
  readonly arms: readonly string[];
  readonly model: string;
  readonly promptVersion: string;
  readonly scorer: ScorerRef;
  readonly judge?: { readonly model: string; readonly promptVersion?: string };
  readonly sampling: SamplingSpec;
  readonly memoryLayer: string | null;
  readonly command: string;
};

export type HarnessCard = {
  readonly schema: typeof HARNESS_CARD_SCHEMA;
  readonly lane: string;
  readonly benchmark: string;
  readonly datasetVersion: string;
  readonly split: string;
  readonly sample: number;
  readonly arms: readonly string[];
  readonly model: string;
  readonly promptVersion: string;
  readonly scorer: ScorerRef;
  readonly judge: JudgeMark;
  readonly sampling: SamplingSpec;
  readonly memoryLayer: string | null;
  readonly command: string;
  readonly harnessHash: string;
};

export type HarnessCalibration = {
  /** Chance-corrected agreement of the evolved evaluator with the reference labels. */
  readonly kappa: number;
  /** Fraction of pairs whose verdict changed when the two candidates swapped position. */
  readonly positionFlipRate: number;
  /** Number of pairs the two calibration figures were computed over. */
  readonly n: number;
};

export type HarnessCardV2Input = HarnessCardInput & {
  readonly evaluatorDigest?: string;
  readonly evaluatorPromptVersion?: string;
  readonly calibration?: HarnessCalibration;
};

export type HarnessCardV2 = {
  readonly schema: typeof HARNESS_CARD_SCHEMA_V2;
  readonly lane: string;
  readonly benchmark: string;
  readonly datasetVersion: string;
  readonly split: string;
  readonly sample: number;
  readonly arms: readonly string[];
  readonly model: string;
  readonly promptVersion: string;
  readonly scorer: ScorerRef;
  readonly judge: JudgeMark;
  readonly sampling: SamplingSpec;
  readonly memoryLayer: string | null;
  readonly command: string;
  readonly evaluatorDigest: string | null;
  readonly evaluatorPromptVersion: string | null;
  readonly calibration: HarnessCalibration | null;
  readonly harnessHash: string;
};

export type AnyHarnessCard = HarnessCard | HarnessCardV2;

type CardBody = Omit<HarnessCard, 'schema' | 'harnessHash'>;

/** A non-empty, trimmed string, or a refusal that names the field. */
function text(value: unknown, what: string): string {
  if (typeof value !== 'string' || value.trim() === '') {
    throw new RangeError(`${what} must be a non-empty string`);
  }
  return value.trim();
}

function armsOf(value: unknown): readonly string[] {
  if (!Array.isArray(value) || value.length === 0) {
    throw new RangeError('arms must be a non-empty list');
  }
  const names = value.map((entry) => text(entry, 'arms entry'));
  if (new Set(names).size !== names.length) {
    throw new RangeError('arms must not repeat a name');
  }
  return names;
}

function scorerOf(value: unknown): ScorerRef {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    throw new RangeError('scorer must be an object with kind and version');
  }
  const record = value as Record<string, unknown>;
  return {
    kind: text(record['kind'], 'scorer.kind'),
    version: text(record['version'], 'scorer.version'),
  };
}

function judgeOf(model: string, value: unknown, scorerKind: string): JudgeMark {
  if (value === undefined) {
    if (scorerKind === 'judge') {
      throw new RangeError('a judge scorer must state its judge model');
    }
    return { kind: 'none' };
  }
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    throw new RangeError('judge must be an object with a model');
  }
  const record = value as Record<string, unknown>;
  const judgeModel = text(record['model'], 'judge.model');
  const promptVersion =
    record['promptVersion'] === undefined ? null : text(record['promptVersion'], 'judge.promptVersion');
  const same = splitProvider(model).sent.toLowerCase() === splitProvider(judgeModel).sent.toLowerCase();
  return {
    kind: same ? 'same-source' : 'heterogeneous',
    judgeModel,
    judgePromptVersion: promptVersion,
    targetModel: model,
  };
}

function samplingOf(value: unknown): SamplingSpec {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    throw new RangeError('sampling must be an object');
  }
  const record = value as Record<string, unknown>;
  const temperature = record['temperature'];
  if (
    temperature !== null &&
    (typeof temperature !== 'number' || !Number.isFinite(temperature) || temperature < 0 || temperature > 2)
  ) {
    throw new RangeError('sampling.temperature must be null or a finite number in [0, 2]');
  }
  const seed = record['seed'];
  if (seed !== null && (typeof seed !== 'number' || !Number.isInteger(seed) || seed < 0)) {
    throw new RangeError('sampling.seed must be null or a non-negative integer');
  }
  const trials = record['trials'];
  if (typeof trials !== 'number' || !Number.isInteger(trials) || trials < 1) {
    throw new RangeError('sampling.trials must be a positive integer');
  }
  const k = record['k'];
  if (k !== null && (typeof k !== 'number' || !Number.isInteger(k) || k < 1 || k > trials)) {
    throw new RangeError('sampling.k must be null or an integer in [1, trials]');
  }
  return { temperature: temperature as number | null, seed: seed as number | null, trials, k: k as number | null };
}

function payloadOf(card: CardBody): Json {
  const judge = card.judge;
  const judgePayload: Json =
    judge.kind === 'none'
      ? { kind: 'none' }
      : {
          kind: judge.kind,
          judgeModel: judge.judgeModel,
          judgePromptVersion: judge.judgePromptVersion,
          targetModel: judge.targetModel,
        };
  return {
    lane: card.lane,
    benchmark: card.benchmark,
    datasetVersion: card.datasetVersion,
    split: card.split,
    sample: card.sample,
    arms: [...card.arms],
    model: card.model,
    promptVersion: card.promptVersion,
    scorer: { kind: card.scorer.kind, version: card.scorer.version },
    judge: judgePayload,
    sampling: {
      temperature: card.sampling.temperature,
      seed: card.sampling.seed,
      trials: card.sampling.trials,
      k: card.sampling.k,
    },
    memoryLayer: card.memoryLayer,
    command: card.command,
  } as Json;
}

function bodyOf(input: HarnessCardInput): CardBody {
  const lane = text(input.lane, 'lane');
  const benchmark = text(input.benchmark, 'benchmark');
  const datasetVersion = text(input.datasetVersion, 'datasetVersion');
  const split = text(input.split, 'split');
  if (!Number.isInteger(input.sample) || input.sample < 1) {
    throw new RangeError('sample must be a positive integer');
  }
  const arms = armsOf(input.arms);
  const model = text(input.model, 'model');
  const promptVersion = text(input.promptVersion, 'promptVersion');
  const scorer = scorerOf(input.scorer);
  const judge = judgeOf(model, input.judge, scorer.kind);
  const sampling = samplingOf(input.sampling);
  const memoryLayer = input.memoryLayer === null ? null : text(input.memoryLayer, 'memoryLayer');
  const command = text(input.command, 'command');
  return {
    lane,
    benchmark,
    datasetVersion,
    split,
    sample: input.sample,
    arms,
    model,
    promptVersion,
    scorer,
    judge,
    sampling,
    memoryLayer,
    command,
  };
}

/** Build a canonical Harness Card and address it by its own content. */
export function harnessCard(input: HarnessCardInput): HarnessCard {
  const body = bodyOf(input);
  return {
    schema: HARNESS_CARD_SCHEMA,
    ...body,
    harnessHash: hashJson(payloadOf(body)),
  };
}

function calibrationOf(value: unknown): HarnessCalibration | null {
  if (value === undefined) return null;
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    throw new RangeError('calibration must be an object with kappa, positionFlipRate and n');
  }
  const record = value as Record<string, unknown>;
  const kappa = record['kappa'];
  if (typeof kappa !== 'number' || !Number.isFinite(kappa) || kappa < -1 || kappa > 1) {
    throw new RangeError('calibration.kappa must be a finite number in [-1, 1]');
  }
  const flip = record['positionFlipRate'];
  if (typeof flip !== 'number' || !Number.isFinite(flip) || flip < 0 || flip > 1) {
    throw new RangeError('calibration.positionFlipRate must be a finite number in [0, 1]');
  }
  const n = record['n'];
  if (typeof n !== 'number' || !Number.isInteger(n) || n < 1) {
    throw new RangeError('calibration.n must be a positive integer');
  }
  return { kappa, positionFlipRate: flip, n };
}

function payloadOfV2(card: CardBody & {
  readonly evaluatorDigest: string | null;
  readonly evaluatorPromptVersion: string | null;
  readonly calibration: HarnessCalibration | null;
}): Json {
  const calibration: Json =
    card.calibration === null
      ? null
      : {
          kappa: card.calibration.kappa,
          positionFlipRate: card.calibration.positionFlipRate,
          n: card.calibration.n,
        };
  return {
    ...(payloadOf(card) as Record<string, Json>),
    evaluatorDigest: card.evaluatorDigest,
    evaluatorPromptVersion: card.evaluatorPromptVersion,
    calibration,
  };
}

/**
 * Build a `/2` card, which additionally binds the scorer to an evolved evaluator digest and
 * calibration reading. The `/1` builder and `/1` hashes are untouched; a `/2` card with none of
 * the optional fields is still valid unless its scorer is an evolved evaluator, in which case the
 * digest is required.
 */
export function harnessCardV2(input: HarnessCardV2Input): HarnessCardV2 {
  const body = bodyOf(input);
  const evaluatorDigest =
    input.evaluatorDigest === undefined ? null : text(input.evaluatorDigest, 'evaluatorDigest');
  const evaluatorPromptVersion =
    input.evaluatorPromptVersion === undefined
      ? null
      : text(input.evaluatorPromptVersion, 'evaluatorPromptVersion');
  const calibration = calibrationOf(input.calibration);
  if (body.scorer.version === EVALUATOR_EVOLUTION_SCORER && evaluatorDigest === null) {
    throw new RangeError(
      `evaluatorDigest is required when scorer.version is ${EVALUATOR_EVOLUTION_SCORER}`,
    );
  }
  const v2 = {
    ...body,
    evaluatorDigest,
    evaluatorPromptVersion,
    calibration,
  };
  return {
    schema: HARNESS_CARD_SCHEMA_V2,
    ...v2,
    harnessHash: hashJson(payloadOfV2(v2)),
  };
}

/** Recompute the content address; a hand-edited card fails here. Accepts `/1` and `/2`. */
export function verifyHarnessCard(card: AnyHarnessCard | unknown): boolean {
  if (card === null || typeof card !== 'object') return false;
  const record = card as Record<string, unknown>;
  try {
    if (record['schema'] === HARNESS_CARD_SCHEMA) {
      return hashJson(payloadOf(card as HarnessCard)) === (record['harnessHash'] as string);
    }
    if (record['schema'] === HARNESS_CARD_SCHEMA_V2) {
      const v2 = card as HarnessCardV2;
      const evaluatorDigest = v2.evaluatorDigest ?? null;
      if (
        typeof v2.scorer?.version === 'string' &&
        v2.scorer.version === EVALUATOR_EVOLUTION_SCORER &&
        evaluatorDigest === null
      ) {
        return false;
      }
      return hashJson(payloadOfV2({ ...v2, evaluatorDigest })) === v2.harnessHash;
    }
    return false;
  } catch {
    return false;
  }
}

const DRIFT_FIELDS = [
  'schema',
  'lane',
  'benchmark',
  'datasetVersion',
  'split',
  'sample',
  'arms',
  'model',
  'promptVersion',
  'scorer.kind',
  'scorer.version',
  'judge.kind',
  'judge.model',
  'judge.promptVersion',
  'judge.targetModel',
  'sampling.temperature',
  'sampling.seed',
  'sampling.trials',
  'sampling.k',
  'memoryLayer',
  'command',
  'evaluatorDigest',
  'evaluatorPromptVersion',
  'calibration.kappa',
  'calibration.positionFlipRate',
  'calibration.n',
] as const;

function flatField(card: AnyHarnessCard, field: (typeof DRIFT_FIELDS)[number]): Json {
  const v2 = card.schema === HARNESS_CARD_SCHEMA_V2 ? card : null;
  const calibration = v2 === null ? null : v2.calibration;
  switch (field) {
    case 'schema':
      return card.schema;
    case 'lane':
      return card.lane;
    case 'benchmark':
      return card.benchmark;
    case 'datasetVersion':
      return card.datasetVersion;
    case 'split':
      return card.split;
    case 'sample':
      return card.sample;
    case 'arms':
      return [...card.arms] as Json;
    case 'model':
      return card.model;
    case 'promptVersion':
      return card.promptVersion;
    case 'scorer.kind':
      return card.scorer.kind;
    case 'scorer.version':
      return card.scorer.version;
    case 'judge.kind':
      return card.judge.kind;
    case 'judge.model':
      return card.judge.kind === 'none' ? null : card.judge.judgeModel;
    case 'judge.promptVersion':
      return card.judge.kind === 'none' ? null : card.judge.judgePromptVersion;
    case 'judge.targetModel':
      return card.judge.kind === 'none' ? null : card.judge.targetModel;
    case 'sampling.temperature':
      return card.sampling.temperature;
    case 'sampling.seed':
      return card.sampling.seed;
    case 'sampling.trials':
      return card.sampling.trials;
    case 'sampling.k':
      return card.sampling.k;
    case 'memoryLayer':
      return card.memoryLayer;
    case 'command':
      return card.command;
    case 'evaluatorDigest':
      return v2 === null ? null : v2.evaluatorDigest;
    case 'evaluatorPromptVersion':
      return v2 === null ? null : v2.evaluatorPromptVersion;
    case 'calibration.kappa':
      return calibration === null ? null : calibration.kappa;
    case 'calibration.positionFlipRate':
      return calibration === null ? null : calibration.positionFlipRate;
    case 'calibration.n':
      return calibration === null ? null : calibration.n;
  }
}

export type CardDrift = {
  readonly same: boolean;
  readonly fields: readonly string[];
};

/** Every card field that differs, named so a reader sees which knob moved. */
export function harnessCardDrift(left: AnyHarnessCard, right: AnyHarnessCard): CardDrift {
  const fields = DRIFT_FIELDS.filter(
    (field) => hashJson(flatField(left, field)) !== hashJson(flatField(right, field)),
  );
  return { same: fields.length === 0, fields };
}

/**
 * Read a serialized or parsed card, accepting both `/1` and `/2`.
 *
 * A parsed card is normalised through the same builder that wrote it and then compared by hash,
 * so a card that was hand-edited, has a missing required field or declares a schema it does not
 * honour is refused by name instead of being silently coerced.
 */
export function parseHarnessCard(raw: unknown): AnyHarnessCard {
  let value: unknown = raw;
  if (typeof raw === 'string') {
    try {
      value = JSON.parse(raw);
    } catch {
      throw new RangeError('harness card is not valid JSON');
    }
  }
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    throw new RangeError('harness card must be an object');
  }
  const record = value as Record<string, unknown>;
  const schema = record['schema'];
  if (schema !== HARNESS_CARD_SCHEMA && schema !== HARNESS_CARD_SCHEMA_V2) {
    throw new RangeError(`unsupported harness card schema ${String(schema)}`);
  }
  const judgeRaw = record['judge'];
  let judgeInput: HarnessCardInput['judge'];
  if (judgeRaw !== undefined) {
    if (judgeRaw === null || typeof judgeRaw !== 'object' || Array.isArray(judgeRaw)) {
      throw new RangeError('judge must be an object with a model');
    }
    const judge = judgeRaw as Record<string, unknown>;
    if (judge['kind'] !== 'none') {
      const promptVersion = judge['judgePromptVersion'];
      judgeInput = {
        model: text(judge['judgeModel'], 'judge.judgeModel'),
        ...(typeof promptVersion === 'string' ? { promptVersion } : {}),
      };
    }
  }
  const base: HarnessCardInput = {
    lane: text(record['lane'], 'lane'),
    benchmark: text(record['benchmark'], 'benchmark'),
    datasetVersion: text(record['datasetVersion'], 'datasetVersion'),
    split: text(record['split'], 'split'),
    sample: record['sample'] as number,
    arms: armsOf(record['arms']),
    model: text(record['model'], 'model'),
    promptVersion: text(record['promptVersion'], 'promptVersion'),
    scorer: scorerOf(record['scorer']),
    ...(judgeInput === undefined ? {} : { judge: judgeInput }),
    sampling: samplingOf(record['sampling']),
    memoryLayer: record['memoryLayer'] === null ? null : text(record['memoryLayer'], 'memoryLayer'),
    command: text(record['command'], 'command'),
  };
  const canonical: AnyHarnessCard =
    schema === HARNESS_CARD_SCHEMA
      ? harnessCard(base)
      : harnessCardV2({
          ...base,
          ...(record['evaluatorDigest'] === undefined || record['evaluatorDigest'] === null
            ? {}
            : { evaluatorDigest: text(record['evaluatorDigest'], 'evaluatorDigest') }),
          ...(record['evaluatorPromptVersion'] === undefined || record['evaluatorPromptVersion'] === null
            ? {}
            : { evaluatorPromptVersion: text(record['evaluatorPromptVersion'], 'evaluatorPromptVersion') }),
          ...(record['calibration'] === undefined || record['calibration'] === null
            ? {}
            : { calibration: record['calibration'] as HarnessCalibration }),
        });
  if (canonical.harnessHash !== record['harnessHash']) {
    throw new RangeError('harness card hash does not match its recomputed content');
  }
  return canonical;
}

/** The refusal a caller with a disjoint-judge requirement needs. */
export function assertHeterogeneous(card: HarnessCard): void {
  if (card.judge.kind === 'none') {
    throw new RangeError('the scorer names no judge, so heterogeneity cannot be claimed');
  }
  if (card.judge.kind === 'same-source') {
    throw new RangeError(
      `the judge '${card.judge.judgeModel}' is the model under test '${card.judge.targetModel}'; ` +
        'a same-source judge cannot certify the target',
    );
  }
}

export type QcriCost = {
  readonly usd: number;
  readonly cny: number;
  readonly calls: number;
};

export type QcriReading = {
  readonly metric: string;
  readonly magnitude: number;
  readonly interval: { readonly low: number; readonly high: number } | null;
  readonly cost: QcriCost | null;
  readonly card: AnyHarnessCard | null;
  readonly rawTrajectoryRef: string | null;
};

export type QcriIssue = {
  readonly field: QcriField;
  readonly reason: string;
};

export type QcriReport = {
  readonly passed: number;
  readonly of: number;
  readonly ok: boolean;
  readonly issues: readonly QcriIssue[];
};

/** Grade a reading against the nine QCRI items; every failure is named. */
export function qcriCheck(reading: QcriReading): QcriReport {
  const issues: QcriIssue[] = [];
  if (typeof reading.metric !== 'string' || reading.metric.trim() === '') {
    issues.push({ field: 'metric', reason: 'the metric is not named' });
  }
  const magnitudeFinite = Number.isFinite(reading.magnitude);
  if (!magnitudeFinite) {
    issues.push({ field: 'magnitude', reason: 'the magnitude is not a finite number' });
  }
  const interval = reading.interval;
  if (interval === null) {
    issues.push({ field: 'interval', reason: 'no interval is attached' });
  } else if (
    !Number.isFinite(interval.low) ||
    !Number.isFinite(interval.high) ||
    interval.low > interval.high
  ) {
    issues.push({ field: 'interval', reason: 'the interval is not a finite ordered pair' });
  } else if (magnitudeFinite && (reading.magnitude < interval.low || reading.magnitude > interval.high)) {
    issues.push({ field: 'interval', reason: 'the interval does not contain its own point estimate' });
  }
  const cost = reading.cost;
  if (cost === null) {
    issues.push({ field: 'cost', reason: 'no cost is attached' });
  } else if (
    !Number.isFinite(cost.usd) ||
    !Number.isFinite(cost.cny) ||
    cost.usd < 0 ||
    cost.cny < 0 ||
    !Number.isInteger(cost.calls) ||
    cost.calls < 0
  ) {
    issues.push({ field: 'cost', reason: 'the cost is not a non-negative finite bill' });
  }
  const card = reading.card;
  if (card === null) {
    issues.push({ field: 'harness', reason: 'no Harness Card is attached' });
  } else if (
    (card.schema !== HARNESS_CARD_SCHEMA && card.schema !== HARNESS_CARD_SCHEMA_V2) ||
    !verifyHarnessCard(card)
  ) {
    issues.push({ field: 'harness', reason: 'the Harness Card is malformed or its hash does not recompute' });
  }
  if (card === null || typeof card.datasetVersion !== 'string' || card.datasetVersion.trim() === '') {
    issues.push({ field: 'datasetVersion', reason: 'the dataset version is not stated' });
  }
  if (card === null || typeof card.scorer?.version !== 'string' || card.scorer.version.trim() === '') {
    issues.push({ field: 'scorerVersion', reason: 'the scorer version is not stated' });
  }
  const judge = card === null ? null : card.judge;
  if (
    judge === null ||
    judge === undefined ||
    !['none', 'same-source', 'heterogeneous'].includes(judge.kind)
  ) {
    issues.push({ field: 'judgeHeterogeneity', reason: 'the judge heterogeneity mark is absent' });
  }
  if (
    typeof reading.rawTrajectoryRef !== 'string' ||
    reading.rawTrajectoryRef.trim() === ''
  ) {
    issues.push({ field: 'rawTrajectoryRef', reason: 'no raw trajectory reference is stated' });
  }
  const passed = QCRI_FIELDS.length - issues.length;
  return { passed, of: QCRI_FIELDS.length, ok: issues.length === 0, issues };
}

/** One line for a report header; the failing items are named when the report is not 9/9. */
export function qcriLine(id: string, report: QcriReport): string {
  if (report.ok) return `[matrix] ${id} qcri=${String(report.passed)}/${String(report.of)}`;
  const named = report.issues.map((issue) => `${issue.field}: ${issue.reason}`).join('; ');
  return `[matrix] ${id} qcri=${String(report.passed)}/${String(report.of)} failed (${named})`;
}
