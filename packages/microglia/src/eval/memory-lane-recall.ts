/**
 * Evidence recall of the memory arm packs, measured offline with no model call.
 *
 * ## Why this measurement exists
 *
 * R377 measured the cortex arm beside the transcript and found no accuracy gain: the full history was
 * already in the prompt, so a pack could only repeat evidence. The obvious next question is whether the
 * remembered notes carry the evidence at all when the transcript is withheld. That question does not
 * need a paid call — every task names the evidence it rests on (`answer_session_ids` for LongMemEval-S,
 * `evidence` dia ids for LoCoMo) and every pack names the ingestion units it rendered — so this module
 * answers it exactly, deterministically, and before any money is spent.
 *
 * A pack covers a task when every evidence ref it names appears in one of the units the pack includes:
 * a session id for LongMemEval-S, a dia id for LoCoMo. A task whose fixture names no evidence refs has
 * a null verdict and is excluded from the coverage ratio rather than counted as covered.
 *
 * A pack is built by the same presets the paid dispatch runs, through the same store: what is measured
 * here is the treatment the record names, not an idealised retriever. The limitation is the same one
 * every fixture reading carries: the fixtures are a six-question excerpt and a five-question
 * conversation, so this is a mechanism reading at that size, not a lane score.
 */
import { createHash } from 'node:crypto';
import { EmbeddedMemory, MemoryJournal } from '../memory/index.js';
import {
  CORTEX_ARM_PRESETS,
  cortexArmPresetOf,
  cortexLanePack,
  ingestLaneTask,
  laneChunks,
  type CortexArmPreset,
  type CortexLaneTask,
  type LaneGranularity,
} from './memory-lane-cortex-arm.js';
import {
  LONG_MEM_EVAL_LANE,
  LOCOMO_LANE,
  locomoTasks,
  longMemEvalTasks,
  type LocomoTask,
  type LongMemEvalTask,
} from './memory-lane-adapters.js';

/** The offline recall default: arms that build packs with no network call (lexical retrieval). */
export const LEXICAL_RECALL_PRESETS: readonly CortexArmPreset[] = CORTEX_ARM_PRESETS.filter(
  (preset) => preset.semantic === undefined,
);

export const MEMORY_LANE_RECALL_SCHEMA = 'microglia.memory-lane-recall/1';
export const MEMORY_LANE_RECALL_METRIC = 'memory-lane-recall@evidence-coverage/1';

export type RecallTaskRecord = {
  readonly id: string;
  readonly hits: number;
  readonly packChars: number;
  readonly evidenceRefs: number;
  readonly coveredRefs: number;
  readonly missing: readonly string[];
  /** Null when the task declares no evidence refs; otherwise every ref appears in the pack. */
  readonly covered: boolean | null;
};

export type RecallArmRecord = {
  readonly arm: string;
  readonly granularity: LaneGranularity;
  readonly stemming: boolean;
  readonly limit: number;
  readonly maxChars: number;
  /** Present only for arms that render neighbour turns; absent keeps R378 records byte-identical. */
  readonly window?: number;
  /** Present only for arms that ask for a concise answer. */
  readonly style?: string;
  /** Present only for arms that resolve relative time words at ingestion. */
  readonly time?: boolean;
  readonly packs: readonly RecallTaskRecord[];
  readonly totals: {
    readonly tasks: number;
    readonly applicable: number;
    readonly covered: number;
    readonly evidenceRefs: number;
    readonly evidenceCovered: number;
    readonly coverage: number;
    readonly meanPackChars: number;
    readonly meanHits: number;
  };
};

export type RecallLaneRecord = {
  readonly lane: typeof LONG_MEM_EVAL_LANE | typeof LOCOMO_LANE;
  readonly fixtureSha256: string;
  readonly tasks: number;
  readonly arms: readonly RecallArmRecord[];
};

export type MemoryLaneRecallRecord = {
  readonly schema: typeof MEMORY_LANE_RECALL_SCHEMA;
  readonly metric: typeof MEMORY_LANE_RECALL_METRIC;
  readonly lanes: readonly RecallLaneRecord[];
  readonly limitations: readonly string[];
};

export const RECALL_LIMITATIONS: readonly string[] = [
  'evidence recall is computed offline over the committed fixtures with no model call: it asks whether the pack includes the evidence session or turn a task names, not whether an answer would be correct',
  'a task whose fixture carries no evidence refs has a null covered verdict and is excluded from the applicable count',
  'each pack is built by the same cortex arm preset the paid dispatch runs, over an in-memory journal, so the reading is of the treatment the record names',
  'the fixtures are a six-question LongMemEval excerpt and a five-question LoCoMo conversation; the coverage is a mechanism reading at that size, not a lane score',
];

function sha256Hex(text: string): string {
  return createHash('sha256').update(text, 'utf8').digest('hex');
}

function round4(value: number): number {
  return Math.round(value * 10000) / 10000;
}

/** The evidence refs a task names, and the ref one turn belongs to. */
function evidenceOf(task: CortexLaneTask): {
  readonly refs: readonly string[];
  readonly refOfTurn: (index: number) => string;
} {
  if (task.benchmark === LONG_MEM_EVAL_LANE) {
    const lme = task as LongMemEvalTask;
    return {
      refs: lme.evidenceSessionIds,
      refOfTurn: (index) => lme.history[index]!.sessionId,
    };
  }
  const locomo = task as LocomoTask;
  return {
    refs: locomo.evidence,
    refOfTurn: (index) => locomo.history[index]!.diaId,
  };
}

/** The chunk index a pack id carries; any other id is a defect rather than an empty verdict. */
function chunkIndexOf(taskId: string, id: string): number {
  const prefix = `${taskId}#m`;
  if (!id.startsWith(prefix)) {
    throw new RangeError(`pack id ${id} does not belong to task ${taskId}`);
  }
  const index = Number(id.slice(prefix.length));
  if (!Number.isInteger(index) || index < 0) {
    throw new RangeError(`pack id ${id} carries no chunk index`);
  }
  return index;
}

/** Which evidence refs one pack covers, from its ids alone. */
export function recallOfPack(
  task: CortexLaneTask,
  preset: Pick<CortexArmPreset, 'granularity'>,
  pack: { readonly ids: readonly string[]; readonly rendered: string },
): RecallTaskRecord {
  const chunks = laneChunks(task, preset.granularity);
  const evidence = evidenceOf(task);
  const hitRefs = new Set<string>();
  for (const id of pack.ids) {
    const index = chunkIndexOf(task.id, id);
    const chunk = chunks[index];
    if (chunk === undefined) {
      throw new RangeError(`pack id ${id} names no ingestion unit of task ${task.id}`);
    }
    for (const turn of chunk.turns) hitRefs.add(evidence.refOfTurn(turn));
  }
  const covered = evidence.refs.filter((ref) => hitRefs.has(ref));
  const missing = evidence.refs.filter((ref) => !hitRefs.has(ref));
  return {
    id: task.id,
    hits: pack.ids.length,
    packChars: pack.rendered.length,
    evidenceRefs: evidence.refs.length,
    coveredRefs: covered.length,
    missing,
    covered: evidence.refs.length === 0 ? null : missing.length === 0,
  };
}

function summarizeArm(preset: CortexArmPreset, packs: readonly RecallTaskRecord[]): RecallArmRecord {
  const applicable = packs.filter((pack) => pack.covered !== null);
  const evidenceRefs = packs.reduce((sum, pack) => sum + pack.evidenceRefs, 0);
  const evidenceCovered = packs.reduce((sum, pack) => sum + pack.coveredRefs, 0);
  const taskCount = packs.length;
  return {
    arm: preset.name,
    granularity: preset.granularity,
    stemming: preset.stemming,
    limit: preset.limit,
    maxChars: preset.maxChars,
    ...(preset.window === undefined ? {} : { window: preset.window }),
    ...(preset.style === undefined ? {} : { style: preset.style }),
    ...(preset.time === true ? { time: true } : {}),
    packs,
    totals: {
      tasks: taskCount,
      applicable: applicable.length,
      covered: applicable.filter((pack) => pack.covered === true).length,
      evidenceRefs,
      evidenceCovered,
      coverage: evidenceRefs === 0 ? 0 : round4(evidenceCovered / evidenceRefs),
      meanPackChars:
        taskCount === 0 ? 0 : Math.round(packs.reduce((sum, pack) => sum + pack.packChars, 0) / taskCount),
      meanHits: taskCount === 0 ? 0 : round4(packs.reduce((sum, pack) => sum + pack.hits, 0) / taskCount),
    },
  };
}

async function recallLane(
  lane: typeof LONG_MEM_EVAL_LANE | typeof LOCOMO_LANE,
  fixtureText: string,
  presets: readonly CortexArmPreset[],
): Promise<RecallLaneRecord> {
  const document = JSON.parse(fixtureText) as unknown;
  const tasks: readonly CortexLaneTask[] =
    lane === LONG_MEM_EVAL_LANE ? longMemEvalTasks(document) : locomoTasks(document);
  const packsByArm = new Map<string, RecallTaskRecord[]>(presets.map((preset) => [preset.name, []]));
  const stores: { readonly granularity: LaneGranularity; readonly time: boolean }[] = [];
  for (const preset of presets) {
    const time = preset.time === true;
    if (!stores.some((store) => store.granularity === preset.granularity && store.time === time)) {
      stores.push({ granularity: preset.granularity, time });
    }
  }
  for (const task of tasks) {
    for (const store of stores) {
      const memory = await EmbeddedMemory.open(new MemoryJournal());
      try {
        await ingestLaneTask(memory, task, store.granularity, store.time);
        for (const preset of presets) {
          if (preset.granularity !== store.granularity || (preset.time === true) !== store.time) continue;
          const pack = await cortexLanePack(memory, task, {
            limit: preset.limit,
            maxChars: preset.maxChars,
            stemming: preset.stemming,
            granularity: preset.granularity,
            ...(preset.window === undefined ? {} : { window: preset.window }),
            ...(preset.time === true ? { time: true } : {}),
          });
          packsByArm.get(preset.name)!.push(recallOfPack(task, preset, pack));
        }
      } finally {
        await memory.close();
      }
    }
  }
  return {
    lane,
    fixtureSha256: sha256Hex(fixtureText),
    tasks: tasks.length,
    arms: presets.map((preset) => summarizeArm(preset, packsByArm.get(preset.name)!)),
  };
}

/**
 * Build the recall record: both lanes, the named presets in the order given.
 *
 * The preset list defaults to the lexical arms in `CORTEX_ARM_PRESETS`: semantic arms need an
 * embedder and an API key, so they are measured by the paid dispatch, not by the offline recall.
 * A stored record names the arms it measured, and checking one rebuilds exactly those arms, so a
 * record written before a later arm existed still replays byte for byte rather than drifting when the
 * registry grows.
 */
export async function buildMemoryLaneRecallRecord(
  longMemEvalText: string,
  locomoText: string,
  presets: readonly CortexArmPreset[] = LEXICAL_RECALL_PRESETS,
): Promise<MemoryLaneRecallRecord> {
  return {
    schema: MEMORY_LANE_RECALL_SCHEMA,
    metric: MEMORY_LANE_RECALL_METRIC,
    lanes: [
      await recallLane(LONG_MEM_EVAL_LANE, longMemEvalText, presets),
      await recallLane(LOCOMO_LANE, locomoText, presets),
    ],
    limitations: RECALL_LIMITATIONS,
  };
}

/** The presets a stored record names, in the order its first lane lists them. */
export function recordedRecallPresets(stored: MemoryLaneRecallRecord): readonly CortexArmPreset[] {
  const first = stored.lanes[0];
  if (first === undefined) throw new RangeError('recall record carries no lane');
  return first.arms.map((arm) => {
    const preset = cortexArmPresetOf(arm.arm);
    if (preset === undefined) throw new RangeError(`recall record names unknown arm: ${arm.arm}`);
    return preset;
  });
}

/** One summary line per lane and arm, plus one line per task, for a run's readback. */
export function memoryLaneRecallLines(record: MemoryLaneRecallRecord): string[] {
  const lines: string[] = [];
  for (const lane of record.lanes) {
    for (const arm of lane.arms) {
      lines.push(
        `[memory-lane-recall] lane=${lane.lane} arm=${arm.arm} covered=${String(arm.totals.covered)}/${String(arm.totals.applicable)} evidence=${String(arm.totals.evidenceCovered)}/${String(arm.totals.evidenceRefs)} coverage=${arm.totals.coverage.toFixed(4)} meanHits=${arm.totals.meanHits.toFixed(2)} meanPackChars=${String(arm.totals.meanPackChars)}`,
      );
      for (const pack of arm.packs) {
        const verdict = pack.covered === null ? 'null' : pack.covered ? 'true' : 'false';
        lines.push(
          `[memory-lane-recall] lane=${lane.lane} arm=${arm.arm} task=${pack.id} hits=${String(pack.hits)} packChars=${String(pack.packChars)} evidence=${String(pack.coveredRefs)}/${String(pack.evidenceRefs)} covered=${verdict} missing=${pack.missing.join(',')}`,
        );
      }
    }
  }
  return lines;
}
