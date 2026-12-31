/**
 * Cortex memory arm for the long-conversation lanes: ingestion, lexical retrieval, one pack.
 *
 * ## What this arm is for
 *
 * P0b measured the two memory lanes on an empty pack: it proved the ceiling, the parser, the scorer and
 * the replay, and said in the record that it was not a statement about memory. This module is the other
 * side. It turns a lane transcript into memory in cortex's own store and asks that store for the notes a
 * question should be answered from, so the dispatch can compare arms on the same fixture, the same
 * model and the same ceiling.
 *
 * ## The treatments, named
 *
 * Every arm is a preset of one treatment type — an ingestion granularity, a retrieval mode, a depth, a
 * character budget and an evidence mode — written down in `CORTEX_ARM_PRESETS` so a record's `arm`
 * field names one configuration rather than a family of them.
 *
 * - **Granularity.** `turn` writes one host-asserted exemplar per transcript turn. `session` writes
 *   one per session: the same verbatim lines, joined, so a question that shares no word with the one
 *   turn that answers it can still match a session that mentions the topic elsewhere. Neither calls a
 *   model, so a store is always reproducible from the fixture bytes.
 * - **Retrieval.** The store is `EmbeddedMemory` over a `CortexJournal`, so ranking is the product's
 *   own BM25 and cortex's admission gate decides which rows are visible. A preset may ask the search
 *   for Porter stems (`stemming: true`), which the store honours through `RecallQuery.stemming`,
 *   because "what did she research" and "Researching adoption agencies" share no surface token.
 * - **Evidence.** `cortex-memory` (R377) keeps the full transcript in the prompt and adds the pack
 *   beside it. The `cortex-notes-*` presets withhold the transcript so the notes are the only
 *   evidence: that is the arm that measures whether what was remembered is sufficient to answer, and
 *   at what prompt cost. Withholding the transcript is a treatment, not a scoring rule — the official
 *   benchmarks supply it — so such a record is a mechanism reading, never a leaderboard cell.
 *
 * A model-extracted summary arm is a separate treatment and would be a new preset, not a change to an
 * existing one: mixing two treatments under one name is how a comparison stops being one.
 *
 * ## What "cortex is the memory layer" means here
 *
 * The storage is a cortex `Storage`. Offline tests use `InMemoryCortexStorage`; the workflow passes
 * `CORTEX_STORAGE_DIST` pointing at cortex's own `SqliteStorage`, so both the `memories` rows and the
 * admission gate are cortex's, and `scripts/cortex-conformance.mjs` keeps the structural contract
 * honest against the real build.
 */
import { pathToFileURL } from 'node:url';
import {
  createKnowledgeItem,
  defaultPolicy,
  normalizeRelativeTime,
  type KnowledgeItem,
} from '../protocol/index.js';
import {
  CortexJournal,
  EmbeddedMemory,
  MemoryJournal,
  polarityAppendPack,
  polarityReadPack,
  type CortexStorage,
  type MemoryEmbedder,
  type MemoryPort,
  type SearchHit,
} from '../memory/index.js';
import { validityFieldAnnotatedPack } from './memory-validity-pack.js';
import type {
  AnswerStyle,
  LocomoTask,
  LongMemEvalTask,
  MemoryLaneEvidence,
  MemoryLanePack,
} from './memory-lane-adapters.js';

/** The R377 arm: turn memories, surface retrieval, transcript plus pack. Its records replay byte for byte. */
export const CORTEX_MEMORY_ARM = 'cortex-memory';
/** The scope task every lane memory is filed under; the namespace is the task id. */
export const CORTEX_LANE_TASK = 'memory.lane';
/** Retrieval depth asked of the store before the character budget is applied. */
export const CORTEX_PACK_LIMIT = 8;
/** Characters of rendered notes one prompt may carry. */
export const CORTEX_PACK_MAX_CHARS = 4000;
/** The fixed clock ingestion runs against, so two runs produce the same confidence values. */
export const CORTEX_LANE_NOW = 1_700_000_000_000;
/** Source trust of a transcript turn: the host read it, nobody paraphrased it. */
export const CORTEX_TURN_TRUST = 0.95;
/** Evidence weight of one turn, which has to clear the policy's `minSupport`. */
export const CORTEX_TURN_WEIGHT = 0.9;

const EXTRACTION_TURN =
  'the cortex arm ingests one verbatim memory item per transcript turn (no model call) and retrieves a lexical top-k pack under a character budget; the rendered pack is stored per item so the prompt hash replays without the store';
const EXTRACTION_SESSION =
  'the cortex arm ingests one verbatim memory item per transcript session (no model call) and retrieves a lexical top-k pack under a character budget; the rendered pack is stored per item so the prompt hash replays without the store';
const EXTRACTION_WINDOW =
  'the cortex arm ingests one verbatim memory item per 1,600-character window of a transcript session, packing consecutive turns without splitting a turn or crossing a session (no model call), and retrieves a lexical top-k pack under a character budget; the rendered pack is stored per item so the prompt hash replays without the store';
const ADMISSION_LIMITATION =
  'cortex\'s admission gate decides which rows are visible: an item whose value is under the gate is withheld at open, and the pack reflects the rows that survived';
const NOTES_ONLY_LIMITATION =
  'the transcript is withheld in this arm: the rendered memory notes are the only evidence the answer sees';
const TREATMENT_LIMITATION =
  'the arm is a treatment, not a leaderboard cell: the fixture is a six-question and five-question excerpt, so a delta between arms is a mechanism reading at that size';
const TREATMENT_LIMITATION_FULL =
  'the arm is a treatment scored by the harness over the full official split, not an official leaderboard submission; a delta between arms is a mechanism reading at that size';

/** Replace the sample-fixture treatment note when the record covers the full official split. */
function fullTreatment(lines: readonly string[], fullSplit: boolean): readonly string[] {
  if (!fullSplit) return lines;
  return lines.map((line) => (line === TREATMENT_LIMITATION ? TREATMENT_LIMITATION_FULL : line));
}
const TIME_NORMALIZED_LIMITATION =
  'relative time words are rewritten against each turn\'s timestamp at ingestion (protocol/time.ts); ambiguous spans such as "last weekend" or "a few days ago" are left verbatim';

/** What the R377 cortex arm adds to the record's limitations, in place of the empty-pack sentence. */
export const CORTEX_ARM_LIMITATIONS: readonly string[] = [
  EXTRACTION_TURN,
  ADMISSION_LIMITATION,
  TREATMENT_LIMITATION,
];

/** How a lane transcript becomes memory items. */
export type LaneGranularity = 'turn' | 'session' | 'window';

/** Characters of transcript one `window` ingestion unit may hold before the next turn opens a unit. */
export const CORTEX_WINDOW_CHARS = 1600;

/** One named memory treatment: what is ingested, how it is retrieved and what the prompt shows. */
export type CortexArmSemantic = {
  /** Cosine share of the relevance term, in (0, 1]. */
  readonly weight: number;
  /** The embedding model the arm was measured with; the opened arm requires a matching embedder. */
  readonly embeddingModel: string;
};

/**
 * Lexical shortlist that bounds which chunks a semantic arm embeds.
 *
 * A semantic arm embeds every chunk a task ingests before cosine can rank anything. The shortlist
 * asks the same cortex store for its stemmed BM25 top-k first and puts only those chunks into the
 * hidden store that carries vectors, so the embedding bill follows the shortlist width rather than
 * the whole task pool. The recall ceiling of each width is measured offline by the lexical
 * prefilter gate; the arm's own reading is the paid counterpart.
 */
export type CortexArmPrefilter = {
  /** Chunks the lexical shortlist lets through; the only chunks that are embedded. */
  readonly k: number;
};

export type CortexArmPreset = {
  readonly name: string;
  readonly granularity: LaneGranularity;
  readonly stemming: boolean;
  readonly limit: number;
  readonly maxChars: number;
  readonly evidence: MemoryLaneEvidence;
  /** Neighbour turns rendered around each turn-level hit, clipped to the hit's own session. */
  readonly window?: number;
  /** Answer format asked of the model; absent is `plain`, the form every R377/R378 record used. */
  readonly style?: AnswerStyle;
  /** Resolve relative time words ("yesterday") against each turn's timestamp at ingestion. */
  readonly time?: boolean;
  /** Semantic half of retrieval; absent keeps the lexical-only ranking of every earlier arm. */
  readonly semantic?: CortexArmSemantic;
  /** Embed only the lexical top-k shortlist; requires `semantic` and a granularity whose chunks it names. */
  readonly prefilter?: CortexArmPrefilter;
  /**
   * Read the pack at the temporal pole the question names (memory/polarity-read).
   *
   * `head` moves up to three dated pole-matching notes to the front under the frame line; `tail` keeps
   * the notes in retrieved order and appends the frame line below them, so a repeated pack keeps its
   * prompt prefix and provider-side prompt caching stays intact.
   */
  readonly polarityRead?: 'head' | 'tail';
  /**
   * Annotate the question-matching dated notes of the rendered pack with their validity spans
   * (`memory-validity-pack`): each matching note ends with ` [valid_from=...,valid_to=...|open]`.
   * Note order, retrieval and the retrieved notes are unchanged; the span is read from the note
   * timestamps of the question's candidate key.
   */
  readonly validityField?: boolean;
};

/**
 * Every memory arm the lane dispatch can run.
 *
 * `cortex-memory` comes first and is the default: it is the R377 arm whose record is committed, so its
 * row must not change. The four `cortex-notes-*` arms are the 2 x 2 treatment matrix over granularity
 * and retrieval normalisation, all with the transcript withheld; the session arms carry a wider budget
 * (16,000 characters, four sessions) because one session digest is 2,462 to 7,613 characters while one
 * turn is a few hundred.
 *
 * The R379 arms extend the turn-level notes arm along the two levers R378's reading pointed at:
 * `-window` renders each hit's neighbouring turns so an answer that never repeats the question's
 * words ("I'm thrilled to make a family for kids who need one" under "Anything you're excited for in
 * the adoption process?") travels with the turn that does; `-concise` asks for the shortest answer
 * phrase, which is the shape LoCoMo's token F1 scores. `cortex-memory-concise` is the transcript
 * control for the style alone.
 *
 * A pseudo-relevance second pass (top-two-hit term expansion fused by reciprocal rank) was built and
 * measured on the offline probe before it was dropped: it left LoCoMo coverage at 4/5 and turned
 * LongMemEval task a2f3aa27 from two covered evidence sessions to one, because the expansion terms
 * of conversational turns are dominated by dates and speaker names. A lever that loses evidence on
 * the probe does not earn a paid run.
 *
 * The R380 arms add the extraction-side lever the R379 reading pointed at: the notes-only window arm
 * answered LoCoMo q1 with the literal "yesterday", a relative word the answering question cannot
 * place on a calendar even though the same statement prefix carries the turn's date. `-time` arms
 * pass each turn's content through `normalizeRelativeTime` before it is stored, so the memory says
 * "on 7 May 2023" rather than "yesterday", and the neighbour window renders the same normalised
 * turns. `cortex-notes-session-stem-time` carries the treatment to the session-granularity arm the
 * judge lane currently measures best; `cortex-notes-stem-window-time` is the plain-style control
 * for the concise LoCoMo arm so each lane's style choice stays isolated from the time treatment.
 *
 * The R391 arm is the LoCoMo counterpart of the LongMemEval-S write-unit winner: the 1,600-character
 * window unit that R389 proved fits every gold unit under a 16,000-character budget, kept concise for
 * the token-F1 lane. `cortex-notes-window-stem-concise-time` (granularity window, top 16, 16,000
 * characters, stemmed, time-normalised, concise) pairs against the turn arm the LoCoMo default
 * measured in R380; the two differ in the write unit and its budget, and both withhold the transcript.
 *
 * The R394 arm pairs the LongMemEval-S window default (`cortex-notes-window-stem-time`) with the
 * hybrid half and the lexical prefilter: `cortex-notes-window-stem-time-hybrid-pre32` keeps the
 * window default's write unit, depth, budget, stemming and time normalisation, adds cosine at weight
 * 0.5, and embeds only the stemmed BM25 top-32 shortlist the lexical prefilter gate measured at
 * 0.9652 evidence recall for 9.69% of the pool's characters, so the full-split pairing pays a
 * shortlist's embedding bill rather than the whole pool's.
 *
 * The R395 arm keeps the LongMemEval-S window default and turns on the read-side polarity policy:
 * `cortex-notes-window-stem-time-polarity` reads the question's temporal frame (past or current),
 * moves the top three dates notes that share a content word with the question to the head in the
 * order the pole names, and renders one frame line above them. Ingestion, retrieval depth, budget
 * and the retrieved rows are the default arm's; the polarity read is the only change.
 *
 * The R407 arm composes both measured halves on the same write unit: the R394 prefiltered hybrid
 * retrieval (`semantic` weight 0.5 over the stemmed lexical top-32 shortlist) and the R395 read-side
 * polarity policy. It adds no third treatment; it tests whether the two gains stack or overlap.
 *
 * The R410 arm keeps the LongMemEval-S window default (`cortex-notes-window-stem-time-polarity`) and
 * adds the read-side validity field the R405 gate priced: each question-matching dated note ends
 * with its validity span, no note is deleted and no other byte of the pack changes. The same
 * renderer serves both lanes, so the LoCoMo default can take the same treatment unchanged.
 *
 * The R500 arm is the next rung of the pack-budget ladder the R494 shadow projected: the R496
 * winner doubles both levers (`limit` 16 -> 32, `maxChars` 16,000 -> 32,000); this arm doubles them
 * again (`cortex-notes-window-stem-time-budget48k`: limit 48, 48,000 characters). The shadow
 * (`prereg/R500-longmemeval-budget48k-pair.md`) projected 10 `truncated -> full` conversions and a
 * net +12 `full` tasks for it at a mean pack of 46,326 characters, one and a half times the 32k arm.
 *
 * The R503 arm keeps the claimed 48k write side and turns on the read side: `cortex-notes-window-
 * stem-time-budget48k-rehearsal` carries the same window unit, limit, budget, stemming and time
 * normalisation with the `rehearsal` answer style (Chain-of-Note: a dated evidence list, then the
 * final `Answer:` line). R502's residual ledger measured 29 of the 48k arm's 60 misses as
 * comprehension or tokenless-answer rows the read side could at best repair (5.8 pp ceiling), and
 * R501 found no write-side budget rung left above the gate. Nothing is written differently: the
 * only changed bytes are the answer instruction and the answer marker.
 */
export const CORTEX_ARM_PRESETS: readonly CortexArmPreset[] = [
  { name: CORTEX_MEMORY_ARM, granularity: 'turn', stemming: false, limit: CORTEX_PACK_LIMIT, maxChars: CORTEX_PACK_MAX_CHARS, evidence: 'transcript' },
  { name: 'cortex-memory-session', granularity: 'session', stemming: false, limit: 4, maxChars: 16000, evidence: 'transcript' },
  { name: 'cortex-notes', granularity: 'turn', stemming: false, limit: CORTEX_PACK_LIMIT, maxChars: CORTEX_PACK_MAX_CHARS, evidence: 'memory-only' },
  { name: 'cortex-notes-stem', granularity: 'turn', stemming: true, limit: CORTEX_PACK_LIMIT, maxChars: CORTEX_PACK_MAX_CHARS, evidence: 'memory-only' },
  { name: 'cortex-notes-session', granularity: 'session', stemming: false, limit: 4, maxChars: 16000, evidence: 'memory-only' },
  { name: 'cortex-notes-session-stem', granularity: 'session', stemming: true, limit: 4, maxChars: 16000, evidence: 'memory-only' },
  { name: 'cortex-notes-stem-window', granularity: 'turn', stemming: true, limit: CORTEX_PACK_LIMIT, maxChars: CORTEX_PACK_MAX_CHARS, evidence: 'memory-only', window: 1 },
  { name: 'cortex-notes-stem-concise', granularity: 'turn', stemming: true, limit: CORTEX_PACK_LIMIT, maxChars: CORTEX_PACK_MAX_CHARS, evidence: 'memory-only', style: 'concise' },
  { name: 'cortex-notes-stem-window-concise', granularity: 'turn', stemming: true, limit: CORTEX_PACK_LIMIT, maxChars: CORTEX_PACK_MAX_CHARS, evidence: 'memory-only', window: 1, style: 'concise' },
  { name: 'cortex-memory-concise', granularity: 'turn', stemming: false, limit: CORTEX_PACK_LIMIT, maxChars: CORTEX_PACK_MAX_CHARS, evidence: 'transcript', style: 'concise' },
  { name: 'cortex-notes-stem-window-time', granularity: 'turn', stemming: true, limit: CORTEX_PACK_LIMIT, maxChars: CORTEX_PACK_MAX_CHARS, evidence: 'memory-only', window: 1, time: true },
  { name: 'cortex-notes-stem-window-concise-time', granularity: 'turn', stemming: true, limit: CORTEX_PACK_LIMIT, maxChars: CORTEX_PACK_MAX_CHARS, evidence: 'memory-only', window: 1, style: 'concise', time: true },
  { name: 'cortex-notes-session-stem-time', granularity: 'session', stemming: true, limit: 4, maxChars: 16000, evidence: 'memory-only', time: true },
  { name: 'cortex-notes-session-stem-time-hybrid', granularity: 'session', stemming: true, limit: 4, maxChars: 16000, evidence: 'memory-only', time: true, semantic: { weight: 0.5, embeddingModel: 'embedding-3' } },
  { name: 'cortex-notes-session-stem-time-dense', granularity: 'session', stemming: true, limit: 4, maxChars: 16000, evidence: 'memory-only', time: true, semantic: { weight: 1, embeddingModel: 'embedding-3' } },
  { name: 'cortex-notes-stem-window-concise-time-hybrid', granularity: 'turn', stemming: true, limit: CORTEX_PACK_LIMIT, maxChars: CORTEX_PACK_MAX_CHARS, evidence: 'memory-only', window: 1, style: 'concise', time: true, semantic: { weight: 0.5, embeddingModel: 'embedding-3' } },
  { name: 'cortex-notes-stem-window-concise-time-dense', granularity: 'turn', stemming: true, limit: CORTEX_PACK_LIMIT, maxChars: CORTEX_PACK_MAX_CHARS, evidence: 'memory-only', window: 1, style: 'concise', time: true, semantic: { weight: 1, embeddingModel: 'embedding-3' } },
  { name: 'cortex-notes-window-stem-time', granularity: 'window', stemming: true, limit: 16, maxChars: 16000, evidence: 'memory-only', time: true },
  { name: 'cortex-notes-window-stem-concise-time', granularity: 'window', stemming: true, limit: 16, maxChars: 16000, evidence: 'memory-only', style: 'concise', time: true },
  { name: 'cortex-notes-window-stem-time-hybrid-pre32', granularity: 'window', stemming: true, limit: 16, maxChars: 16000, evidence: 'memory-only', time: true, semantic: { weight: 0.5, embeddingModel: 'embedding-3' }, prefilter: { k: 32 } },
  { name: 'cortex-notes-window-stem-time-polarity', granularity: 'window', stemming: true, limit: 16, maxChars: 16000, evidence: 'memory-only', time: true, polarityRead: 'head' },
  { name: 'cortex-notes-window-stem-time-polarity-tail', granularity: 'window', stemming: true, limit: 16, maxChars: 16000, evidence: 'memory-only', time: true, polarityRead: 'tail' },
  { name: 'cortex-notes-window-stem-time-hybrid-pre32-polarity', granularity: 'window', stemming: true, limit: 16, maxChars: 16000, evidence: 'memory-only', time: true, semantic: { weight: 0.5, embeddingModel: 'embedding-3' }, prefilter: { k: 32 }, polarityRead: 'head' },
  { name: 'cortex-notes-window-stem-time-polarity-validity', granularity: 'window', stemming: true, limit: 16, maxChars: 16000, evidence: 'memory-only', time: true, polarityRead: 'head', validityField: true },
  { name: 'cortex-notes-window-stem-time-budget32k', granularity: 'window', stemming: true, limit: 32, maxChars: 32000, evidence: 'memory-only', time: true },
  { name: 'cortex-notes-window-stem-time-budget48k', granularity: 'window', stemming: true, limit: 48, maxChars: 48000, evidence: 'memory-only', time: true },
  { name: 'cortex-notes-window-stem-time-budget48k-rehearsal', granularity: 'window', stemming: true, limit: 48, maxChars: 48000, evidence: 'memory-only', style: 'rehearsal', time: true },
];

/** The preset names in table order, for the error a typo gets and for a workflow's list. */
export const CORTEX_ARM_NAMES: readonly string[] = CORTEX_ARM_PRESETS.map((preset) => preset.name);

/** The preset one arm name names, or undefined for a name this module does not define. */
export function cortexArmPresetOf(name: string): CortexArmPreset | undefined {
  return CORTEX_ARM_PRESETS.find((preset) => preset.name === name);
}

/** Whether one arm retrieves through a semantic embedder and therefore needs an API key. */
export function cortexArmNeedsEmbedding(name: string): boolean {
  return cortexArmPresetOf(name)?.semantic !== undefined;
}

/**
 * The limitation lines one arm's record carries, by arm name alone.
 *
 * A replay rebuilds the record from the arm string in the file, so this has to be a pure function of
 * the name: the R377 arm returns its frozen three-line list, every arm added after it carries one
 * configuration line so a record read on its own says which treatment produced it.
 */
export function memoryArmLimitations(arm: string, fullSplit = false): readonly string[] {
  const preset = cortexArmPresetOf(arm);
  if (preset === undefined) {
    throw new RangeError(`unknown memory arm: ${arm}`);
  }
  if (preset.name === CORTEX_MEMORY_ARM) return fullTreatment(CORTEX_ARM_LIMITATIONS, fullSplit);
  const windowPart = preset.window === undefined ? '' : ` window=${String(preset.window)}`;
  const windowCharsPart = preset.granularity === 'window' ? ` windowChars=${String(CORTEX_WINDOW_CHARS)}` : '';
  const stylePart = preset.style === undefined ? '' : ` style=${preset.style}`;
  const timePart = preset.time === true ? ' time=normalized' : '';
  const semanticPart =
    preset.semantic === undefined
      ? ''
      : ` semantic=${preset.semantic.weight === 1 ? 'dense' : 'hybrid'}(${preset.semantic.embeddingModel},weight=${String(preset.semantic.weight)})`;
  const prefilterPart =
    preset.prefilter === undefined ? '' : ` prefilter=lexical-top${String(preset.prefilter.k)}`;
  const polarityPart =
    preset.polarityRead === undefined
      ? ''
      : preset.polarityRead === 'tail'
        ? ' read=polarity-tail'
        : ' read=polarity';
  const validityPart = preset.validityField === true ? ' validity=spans' : '';
  return fullTreatment([
    preset.granularity === 'session'
      ? EXTRACTION_SESSION
      : preset.granularity === 'window'
        ? EXTRACTION_WINDOW
        : EXTRACTION_TURN,
    ADMISSION_LIMITATION,
    ...(preset.evidence === 'memory-only' ? [NOTES_ONLY_LIMITATION] : []),
    ...(preset.time === true ? [TIME_NORMALIZED_LIMITATION] : []),
    ...(preset.semantic === undefined
      ? []
      : [
          `retrieval blends embedding cosine (weight ${String(preset.semantic.weight)}) with BM25 through cortex's embedded store; the rendered pack is stored per item, so replay needs no embedding call`,
        ]),
    ...(preset.prefilter === undefined
      ? []
      : [
          `only the stemmed lexical top-${String(preset.prefilter.k)} window shortlist of the task's own cortex store is ingested into the embedding store, so the embedding bill follows the shortlist width; a chunk ranked below the shortlist cannot be recovered by cosine`,
        ]),
    ...(preset.polarityRead === 'head'
      ? [
          'read-side polarity policy: the question\'s temporal frame is detected (past or current), up to three dated notes sharing a content word with the question are rendered first in the order that pole names, and one frame line states the preference; ingestion, retrieval and the retrieved rows are unchanged',
        ]
      : []),
    ...(preset.polarityRead === 'tail'
      ? [
          'read-side polarity frame: the question\'s temporal frame is detected (past or current) and one frame line is appended below the notes when a dated note shares a content word with the question; note order, ingestion, retrieval and the retrieved rows are unchanged, so a repeated pack keeps its prompt prefix',
        ]
      : []),
    ...(preset.validityField === true
      ? [
          'read-side validity field: every question-matching dated note of the rendered pack ends with its validity span (valid_from=..., valid_to=... or open) computed from the note timestamps of the question\'s candidate key; note order, retrieval and the retrieved notes are unchanged',
        ]
      : []),
    ...(preset.style === 'rehearsal'
      ? [
          'read-side rehearsal style (Chain-of-Note): the answer prompt asks for a dated evidence list before the final answer and the scorer reads only the text after the last line beginning with "Answer:" (the full reply when no such line exists); ingestion, retrieval and the retrieved notes are unchanged',
        ]
      : []),
    TREATMENT_LIMITATION,
    `this arm's configuration: granularity=${preset.granularity} retrieval=${preset.stemming ? 'stemmed' : 'surface'} limit=${String(preset.limit)} maxChars=${String(preset.maxChars)}${windowPart}${windowCharsPart}${stylePart}${timePart}${semanticPart}${prefilterPart}${polarityPart}${validityPart}`,
  ], fullSplit);
}

/**
 * The answer style an arm asks for, by arm name alone.
 *
 * The style is part of how the prompt asks for the answer, so the replay derives it from the arm
 * string in the record exactly as it derives the limitation lines: absent or unknown arms (the
 * empty-pack baseline) are `plain`, the form every record before R379 was written in.
 */
export function answerStyleOf(arm: string): AnswerStyle {
  return cortexArmPresetOf(arm)?.style ?? 'plain';
}

export type CortexLaneTask = LongMemEvalTask | LocomoTask;

/** What `--memory` resolved to: the baseline, or one named preset. */
export type MemoryArmChoice = 'none' | CortexArmPreset;

type CortexStorageModule = {
  readonly SqliteStorage?: new (options: { readonly filename?: string }) => CortexStorage;
};

function isLongMemEval(task: CortexLaneTask): task is LongMemEvalTask {
  return task.benchmark === 'longmemeval-s';
}

/** One line per statement: newlines inside a turn collapse so one memory stays one bullet. */
function oneLine(text: string): string {
  return text.replace(/\s+/g, ' ').trim();
}

/** The CLI memory choice: empty or `none` is the empty-pack baseline, `cortex` is the R377 arm's alias. */
export function memoryArmChoiceOf(value: string): MemoryArmChoice {
  const raw = value.trim();
  if (raw === '' || raw === 'none') return 'none';
  const preset = cortexArmPresetOf(raw === 'cortex' ? CORTEX_MEMORY_ARM : raw);
  if (preset === undefined) {
    throw new RangeError(`memory layer must be none or one of ${CORTEX_ARM_NAMES.join(', ')}, not '${value}'`);
  }
  return preset;
}

/**
 * What each turn of a lane task becomes as a memory statement, in lane order.
 *
 * With `time`, each turn's content is first resolved against that turn's own timestamp, so a note
 * stored today keeps its calendar meaning when a question asks about it tomorrow.
 */
export function laneTurnStatements(task: CortexLaneTask, time = false): readonly string[] {
  if (isLongMemEval(task)) {
    return task.history.map((message) => {
      const content = time ? normalizeRelativeTime(message.content, message.at) : message.content;
      return oneLine(`[${message.at}] (${message.sessionId}) ${message.role}: ${content}`);
    });
  }
  const locomo = task as LocomoTask;
  return locomo.history.map((message) => {
    const caption = message.caption === undefined ? '' : ` [image: ${message.caption}]`;
    const content = time ? normalizeRelativeTime(message.content, message.at) : message.content;
    return oneLine(`[${message.diaId} @ ${message.at}] ${message.speaker}: ${content}${caption}`);
  });
}

/** One ingestion unit: the statement it stores and the turn indexes it was built from. */
export type LaneChunk = {
  readonly statement: string;
  readonly turns: readonly number[];
};

/**
 * The ingestion units of one task: every turn, or one joined statement per session.
 *
 * Session chunks keep the session's own order and the order sessions first appear, and a session is
 * never split across two chunks: the digest is only useful if the turn that states the topic and the
 * turn that answers the question can be retrieved together.
 */
export function laneChunks(
  task: CortexLaneTask,
  granularity: LaneGranularity = 'turn',
  time = false,
  windowChars: number = CORTEX_WINDOW_CHARS,
): readonly LaneChunk[] {
  const statements = laneTurnStatements(task, time);
  if (granularity === 'turn') {
    return statements.map((statement, index) => ({ statement, turns: [index] }));
  }
  if (!Number.isInteger(windowChars) || windowChars < 1) {
    throw new RangeError('windowChars must be a positive integer');
  }
  const groups = new Map<string, number[]>();
  for (let index = 0; index < statements.length; index += 1) {
    const session = isLongMemEval(task)
      ? task.history[index]!.sessionId
      : (task as LocomoTask).history[index]!.sessionId;
    const existing = groups.get(session);
    if (existing === undefined) groups.set(session, [index]);
    else existing.push(index);
  }
  if (granularity === 'session') {
    return [...groups.values()].map((turns) => ({
      statement: turns.map((index) => statements[index]!).join('\n'),
      turns,
    }));
  }
  const windows: LaneChunk[] = [];
  for (const turns of groups.values()) {
    let current: number[] = [];
    let chars = 0;
    for (const index of turns) {
      const statement = statements[index]!;
      const next = chars === 0 ? statement.length : chars + 1 + statement.length;
      if (current.length > 0 && next > windowChars) {
        windows.push({ statement: current.map((turn) => statements[turn]!).join('\n'), turns: current });
        current = [];
        chars = 0;
      }
      chars = chars === 0 ? statement.length : chars + 1 + statement.length;
      current.push(index);
    }
    if (current.length > 0) {
      windows.push({ statement: current.map((turn) => statements[turn]!).join('\n'), turns: current });
    }
  }
  return windows;
}

/**
 * The knowledge items one task contributes, one host-asserted exemplar per ingestion unit.
 *
 * The tier is `host-asserted` because the host read the transcript rather than the user writing a
 * claim; the policy therefore admits one observation, which is the difference between a stored turn
 * and a user-text claim that needs corroboration. Ids carry the chunk index so two units can never
 * collide, and the namespace is the task id so one store can hold a whole lane without tasks reading
 * each other's memories.
 */
export function laneChunkItems(
  task: CortexLaneTask,
  granularity: LaneGranularity = 'turn',
  time = false,
  windowChars: number = CORTEX_WINDOW_CHARS,
): readonly KnowledgeItem[] {
  return laneChunks(task, granularity, time, windowChars).map((chunk, index) =>
    createKnowledgeItem(
      {
        namespace: task.id,
        kind: 'exemplar',
        scope: { task: CORTEX_LANE_TASK },
        statement: chunk.statement,
        evidence: {
          feedbackId: `lane:${task.id}`,
          runId: `lane:${task.id}`,
          at: CORTEX_LANE_NOW,
          weight: CORTEX_TURN_WEIGHT,
        },
        trust: CORTEX_TURN_TRUST,
        dedupeKey: `${task.id}#${String(index)}`,
        tier: 'host-asserted',
      },
      defaultPolicy,
      CORTEX_LANE_NOW,
      laneChunkId(task.id, index),
    ),
  );
}

/** The turn-granularity items: the R377 form, kept as the name its tests and records use. */
export function laneTurnItems(task: CortexLaneTask, time = false): readonly KnowledgeItem[] {
  return laneChunkItems(task, 'turn', time);
}

/** Write one task's ingestion units into the memory. Returns how many items were written. */
export async function ingestLaneTask(
  memory: MemoryPort,
  task: CortexLaneTask,
  granularity: LaneGranularity = 'turn',
  time = false,
  windowChars: number = CORTEX_WINDOW_CHARS,
): Promise<number> {
  const items = laneChunkItems(task, granularity, time, windowChars);
  for (const item of items) await memory.putKnowledge(item);
  return items.length;
}

/**
 * Render the store's hits as a pack, stopping before the first line that would exceed the budget.
 *
 * The stopping rule is `stop`, not `skip`: hits arrive best first, and once one line is in the pack,
 * skipping an oversized later hit to reach a weaker one would make the composition of the pack depend
 * on the length of memories that did not make it.
 *
 * The one exception is the head. R387 measured 136 of 500 LongMemEval-S session packs (0.272) rendered
 * empty while the store held four hits, because the top-ranked session chunk was longer than the
 * 16,000-character budget and the old `break` returned before admitting any line. An empty pack is not
 * a smaller pack: its prompt says there is no memory, and the store's second-ranked session is thrown
 * away by the size of the first. So while nothing has been admitted yet, an oversized hit is skipped,
 * and the first hit that fits becomes the pack's head; after that the stop rule is unchanged. In the
 * R387 lexical probe this admits a head in 491 of 500 tasks, raises gold-in-pack from 138 to 156 rows
 * and keeps the pack within budget (`memory-pack-fit-gate`).
 */
export function renderPackHits(hits: readonly SearchHit[], maxChars: number = CORTEX_PACK_MAX_CHARS): MemoryLanePack {
  if (!Number.isInteger(maxChars) || maxChars < 0) {
    throw new RangeError('maxChars must be a non-negative integer');
  }
  let rendered = '';
  const ids: string[] = [];
  for (const hit of hits) {
    const line = `- ${oneLine(hit.item.statement)}`;
    const next = rendered === '' ? line : `${rendered}\n${line}`;
    if (next.length > maxChars) {
      if (ids.length === 0) continue;
      break;
    }
    rendered = next;
    ids.push(hit.item.id);
  }
  return { rendered, ids };
}

export type CortexLanePackOptions = {
  readonly limit?: number;
  readonly maxChars?: number;
  readonly stemming?: boolean;
  /** Neighbour turns rendered around each turn-level hit, clipped to the hit's own session. */
  readonly window?: number;
  /** The granularity the store was ingested at; only a turn-granularity store has neighbours. */
  readonly granularity?: LaneGranularity;
  /** Whether the store's statements were normalised against each turn's timestamp. */
  readonly time?: boolean;
  /** Read the rendered pack at the question's temporal pole (memory/polarity-read). */
  readonly polarityRead?: 'head' | 'tail';
  /** Annotate each question-matching dated note with its validity span (memory-validity-pack). */
  readonly validityField?: boolean;
};

/** The id one ingestion unit carries: namespace-carrying so two tasks never collide. */
export function laneChunkId(taskId: string, index: number): string {
  return `${taskId}#m${String(index).padStart(4, '0')}`;
}

/** The chunk index a stored memory id names; any other id is a contract defect, not an empty pack. */
function chunkIndexOf(taskId: string, id: string): number {
  const prefix = `${taskId}#m`;
  if (!id.startsWith(prefix)) throw new RangeError(`pack id ${id} does not belong to task ${taskId}`);
  const index = Number(id.slice(prefix.length));
  if (!Number.isInteger(index) || index < 0) throw new RangeError(`pack id ${id} carries no chunk index`);
  return index;
}

/** The session of every turn, so a neighbour window never crosses a session boundary. */
function turnSessions(task: CortexLaneTask): readonly string[] {
  return isLongMemEval(task)
    ? task.history.map((message) => message.sessionId)
    : (task as LocomoTask).history.map((message) => message.sessionId);
}

/**
 * Render turn-level hits with their neighbouring turns: the hit itself plus `window` turns on each
 * side, clipped to the hit's own session, best hit first and each turn once.
 *
 * A conversation's answer turn usually does not repeat the question's words: "Anything you're
 * excited for in the adoption process?" is followed by "I'm thrilled to make a family for kids who
 * need one". Retrieving the question turn alone hands the model a question it cannot answer from
 * the notes; the neighbour turns are the same ingested units rendered beside it, so the pack ids
 * name every chunk whose statement appears in the pack and the evidence recall of a pack stays an
 * exact statement about its text.
 */
export function renderWindowedPack(
  task: CortexLaneTask,
  hits: readonly SearchHit[],
  window: number,
  maxChars: number = CORTEX_PACK_MAX_CHARS,
  time = false,
): MemoryLanePack {
  if (!Number.isInteger(window) || window < 0) throw new RangeError('window must be a non-negative integer');
  if (!Number.isInteger(maxChars) || maxChars < 0) {
    throw new RangeError('maxChars must be a non-negative integer');
  }
  const statements = laneTurnStatements(task, time);
  const sessions = turnSessions(task);
  let rendered = '';
  const ids: string[] = [];
  const emitted = new Set<number>();
  let full = false;
  for (const hit of hits) {
    const index = chunkIndexOf(task.id, hit.item.id);
    const session = sessions[index];
    const low = Math.max(0, index - window);
    const high = Math.min(statements.length - 1, index + window);
    for (let turn = low; turn <= high; turn += 1) {
      if (sessions[turn] !== session || emitted.has(turn)) continue;
      const line = `- ${oneLine(statements[turn]!)}`;
      const next = rendered === '' ? line : `${rendered}\n${line}`;
      if (next.length > maxChars) {
        // Same head rule as `renderPackHits`: an oversized turn is skipped only while the pack is
        // still empty; once one line is in, the first overflow ends the pack.
        if (ids.length === 0) continue;
        full = true;
        break;
      }
      rendered = next;
      emitted.add(turn);
      ids.push(laneChunkId(task.id, turn));
    }
    if (full) break;
  }
  return { rendered, ids };
}

/** Ask the memory for the notes one question is answered from. */
export async function cortexLanePack(
  memory: MemoryPort,
  task: CortexLaneTask,
  options: CortexLanePackOptions = {},
): Promise<MemoryLanePack> {
  const limit = options.limit ?? CORTEX_PACK_LIMIT;
  const maxChars = options.maxChars ?? CORTEX_PACK_MAX_CHARS;
  const first = await memory.search({
    task: CORTEX_LANE_TASK,
    text: task.question,
    namespace: task.id,
    limit,
    ...(options.stemming === true ? { stemming: true } : {}),
  });
  const hits = first;
  const window = options.window ?? 0;
  const pack =
    window > 0 && (options.granularity ?? 'turn') === 'turn'
      ? renderWindowedPack(task, hits, window, maxChars, options.time === true)
      : renderPackHits(hits, maxChars);
  let rendered = pack.rendered;
  if (options.validityField === true) {
    const lane = isLongMemEval(task) ? 'longmemeval-s' : 'locomo10';
    const speakers = isLongMemEval(task)
      ? []
      : [...new Set(task.history.map((message) => message.speaker))];
    rendered = validityFieldAnnotatedPack(rendered, lane, task.question, speakers).annotated;
  }
  if (options.polarityRead === undefined) return { rendered, ids: pack.ids };
  const read =
    options.polarityRead === 'tail'
      ? polarityAppendPack(rendered, task.question)
      : polarityReadPack(rendered, task.question);
  return { rendered: read, ids: pack.ids };
}

/** The seam the dispatch drives: a named arm that answers the pack for each task, and can close. */
export type CortexLaneArm = {
  readonly name: string;
  readonly evidence: MemoryLaneEvidence;
  packFor(task: CortexLaneTask): Promise<MemoryLanePack>;
  close(): Promise<void>;
};

export type OpenCortexLaneArmOptions = {
  readonly storage: CortexStorage;
  readonly admit?: number;
  readonly preset?: CortexArmPreset;
  /** Required for a preset that carries `semantic`; the model must match the measured one. */
  readonly embedder?: MemoryEmbedder;
};

/**
 * Open a cortex-backed arm over a storage.
 *
 * `admit` is forwarded only when given: the journal's default is cortex's own threshold, and passing
 * `undefined` explicitly would read as "configured" in a caller that logs its options.
 */
export async function openCortexLaneArm(options: OpenCortexLaneArmOptions): Promise<CortexLaneArm> {
  const preset = options.preset ?? CORTEX_ARM_PRESETS[0]!;
  let semanticOptions: { readonly embedder: MemoryEmbedder; readonly weight: number } | undefined;
  if (preset.semantic !== undefined) {
    const embedder = options.embedder;
    if (embedder === undefined) {
      throw new RangeError(
        `memory arm ${preset.name} needs a semantic embedder for ${preset.semantic.embeddingModel}`,
      );
    }
    if (embedder.model !== preset.semantic.embeddingModel) {
      throw new RangeError(
        `memory arm ${preset.name} was measured with ${preset.semantic.embeddingModel}, got ${embedder.model}`,
      );
    }
    semanticOptions = { embedder, weight: preset.semantic.weight };
  }
  if (preset.prefilter !== undefined) {
    if (preset.semantic === undefined) {
      throw new RangeError(`memory arm ${preset.name} carries a prefilter without semantic retrieval`);
    }
    if (!Number.isInteger(preset.prefilter.k) || preset.prefilter.k < 1) {
      throw new RangeError(`memory arm ${preset.name} prefilter k must be a positive integer`);
    }
  }
  const journal = new CortexJournal({
    storage: options.storage,
    ...(options.admit === undefined ? {} : { admit: options.admit }),
  });
  const memory = await EmbeddedMemory.open(journal, semanticOptions);
  /** The lexical store whose own BM25 names the shortlist; kept only for the prefiltered arms. */
  const lexical =
    preset.prefilter === undefined ? undefined : await EmbeddedMemory.open(new MemoryJournal());
  return {
    name: preset.name,
    evidence: preset.evidence,
    packFor: async (task: CortexLaneTask): Promise<MemoryLanePack> => {
      if (preset.prefilter === undefined) {
        await ingestLaneTask(memory, task, preset.granularity, preset.time === true);
      } else {
        await ingestLaneTask(lexical!, task, preset.granularity, preset.time === true);
        const shortlist = await lexical!.search({
          task: CORTEX_LANE_TASK,
          text: task.question,
          namespace: task.id,
          limit: preset.prefilter.k,
          ...(preset.stemming ? { stemming: true } : {}),
        });
        const items = laneChunkItems(task, preset.granularity, preset.time === true);
        for (const hit of shortlist) {
          const index = chunkIndexOf(task.id, hit.item.id);
          await memory.putKnowledge(items[index]!);
        }
      }
      return cortexLanePack(memory, task, {
        limit: preset.limit,
        maxChars: preset.maxChars,
        stemming: preset.stemming,
        granularity: preset.granularity,
        ...(preset.window === undefined ? {} : { window: preset.window }),
        ...(preset.time === true ? { time: true } : {}),
        ...(preset.polarityRead === undefined ? {} : { polarityRead: preset.polarityRead }),
        ...(preset.validityField === true ? { validityField: true } : {}),
      });
    },
    close: async () => {
      if (lexical !== undefined) await lexical.close();
      await memory.close();
    },
  };
}

/**
 * Open cortex's own SQLite storage from the build `CORTEX_STORAGE_DIST` names.
 *
 * The module is loaded at runtime rather than imported so the package keeps no build-time dependency
 * on a repository that is not on npm yet; `CORTEX_STORAGE_FILE` names the database file and an unset
 * value means cortex's `:memory:` default.
 */
export async function openCortexLaneStorage(
  env: Readonly<Record<string, string | undefined>>,
): Promise<CortexStorage> {
  const dist = (env['CORTEX_STORAGE_DIST'] ?? '').trim();
  if (dist === '') {
    throw new RangeError(
      'memory layer cortex requires CORTEX_STORAGE_DIST pointing at cortex-storage\'s sqlite module',
    );
  }
  const loaded = (await import(pathToFileURL(dist).href)) as CortexStorageModule;
  if (typeof loaded.SqliteStorage !== 'function') {
    throw new RangeError(`cortex build at ${dist} exports no SqliteStorage`);
  }
  const file = (env['CORTEX_STORAGE_FILE'] ?? '').trim();
  return new loaded.SqliteStorage(file === '' ? {} : { filename: file });
}
