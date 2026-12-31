/**
 * The two long-conversation memory lanes, expressed through the five-method lane contract.
 *
 * P0 names six missing benchmark adapters. This module builds the first two — LongMemEval-S and
 * LoCoMo — against the official dataset shapes and the official scoring arithmetic, without a
 * model call. A lane adapter is the part a paid dispatch cannot invent later: the loader decides
 * task order before any fold is drawn, the prompt decides where the pack sits, the parser decides
 * what counts as an answer, and the scorer decides what counts as correct. Getting those four
 * wrong is how a lane publishes a number that belongs to its harness rather than to memory.
 *
 * ## What is ported, and from where
 *
 * - **LoCoMo** (`snap-research/locomo`, ACL 2024): `normalize_answer`, `f1_score`, multi-answer
 *   `f1` and the five-category dispatcher are ported from `task_eval/evaluation.py`. The official
 *   F1 stems tokens with NLTK's `PorterStemmer` in its default `NLTK_EXTENSIONS` mode; the stemmer
 *   here reproduces that mode including its irregular table, its length-four `ies`/`ied` rules and
 *   its two-letter vowel-consonant `cvc` clause, and is pinned against a 2,143-word vocabulary from
 *   the committed conversation with zero differences.
 * - **LongMemEval-S** (`xiaowu0162/LongMemEval`): the official judge is an LLM call per question
 *   (`src/evaluation/evaluate_qa.py`, gpt-4o, temperature 0). Its six answer-check prompts are
 *   ported verbatim into `longMemEvalJudgePrompt`, so a paid dispatch can reuse them without
 *   rewriting the wording. Offline, `score` is a deterministic strict-containment pre-check and is
 *   never presented as the judge's verdict; the prompt is the contract the judge will receive.
 *
 * ## Why the scorers are not one function
 *
 * LongMemEval's correctness is a judge's reading of whether a response contains the answer (with
 * temporal off-by-one tolerance, knowledge-update precedence and preference rubrics). LoCoMo's is
 * an F1 over stemmed tokens, averaged over comma-separated gold sub-answers for multi-hop questions,
 * and a string test for the adversarial category. Flattening them into one "contains" rule would
 * make one lane silently score like the other. Each adapter owns its own metric.
 *
 * ## What this module refuses to claim
 *
 * No model is called and no network is read. The committed fixtures are real public samples sized
 * for offline contract tests, not the full benchmarks: the counts below are fixture counts. No
 * leaderboard cell is produced; a cell needs a paid dispatch that scores every task in the split
 * and an official judge where the benchmark requires one.
 */
import { createHash } from 'node:crypto';
import type { LaneAdapter } from '@agentix-e/microglia/protocol';
import { stemToken } from '../protocol/index.js';
import { assertNoDownstreamDomainWords } from './domain-guard.js';

export const MEMORY_LANE_SCHEMA = 'microglia.memory-lane-adapters/1';
export const MEMORY_LANE_METRIC = 'memory-lane-adapters@official-readers/1';
export const LONG_MEM_EVAL_LANE = 'longmemeval-s';
export const LOCOMO_LANE = 'locomo10';

export const LONG_MEM_EVAL_QUESTION_TYPES = [
  'single-session-user',
  'single-session-assistant',
  'multi-session',
  'temporal-reasoning',
  'knowledge-update',
  'single-session-preference',
] as const;

export type LongMemEvalQuestionType = (typeof LONG_MEM_EVAL_QUESTION_TYPES)[number];

export const LOCOMO_CATEGORIES = [1, 2, 3, 4, 5] as const;

export type LocomoCategory = (typeof LOCOMO_CATEGORIES)[number];

/**
 * The boolean correctness threshold for LoCoMo's continuous F1.
 *
 * LoCoMo publishes mean F1, not a correct/incorrect rate. The protocol's `score` returns a boolean
 * for gates that count correct answers, so this adapter declares its binarisation rather than
 * hiding one: an item is correct at F1 >= 0.5. The published metric stays available as
 * `locomoItemMetric` and the readback records the raw value.
 */
export const LOCOMO_CORRECT_THRESHOLD = 0.5;

export type LongMemEvalHistoryMessage = {
  readonly role: 'user' | 'assistant';
  readonly content: string;
  readonly at: string;
  readonly sessionId: string;
};

export type LocomoHistoryMessage = {
  readonly role: 'user' | 'assistant';
  readonly content: string;
  readonly at: string;
  readonly sessionId: string;
  readonly diaId: string;
  readonly speaker: string;
  readonly caption?: string;
};

export type MemoryLanePack = {
  readonly rendered: string;
  readonly ids: readonly string[];
};

export type MemoryLaneCandidate = {
  readonly text: string;
};

export type LongMemEvalTask = {
  readonly id: string;
  readonly benchmark: typeof LONG_MEM_EVAL_LANE;
  readonly questionType: LongMemEvalQuestionType;
  readonly question: string;
  readonly answer: string;
  readonly questionDate: string;
  readonly abstention: boolean;
  readonly history: readonly LongMemEvalHistoryMessage[];
  readonly evidenceSessionIds: readonly string[];
};

export type LocomoTask = {
  readonly id: string;
  readonly benchmark: typeof LOCOMO_LANE;
  readonly sampleId: string;
  readonly index: number;
  readonly category: LocomoCategory;
  readonly question: string;
  readonly answer: string;
  readonly adversarialAnswer?: string;
  readonly evidence: readonly string[];
  readonly history: readonly LocomoHistoryMessage[];
};

function requireRecord(value: unknown, label: string): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new RangeError(`${label}: expected object`);
  }
  return value as Record<string, unknown>;
}

function requireArray(value: unknown, label: string): readonly unknown[] {
  if (!Array.isArray(value)) throw new RangeError(`${label}: expected array`);
  return value;
}

function requireString(value: unknown, label: string): string {
  if (typeof value !== 'string' || value.trim() === '') {
    throw new RangeError(`${label}: expected non-empty string`);
  }
  return value;
}

function optionalString(value: unknown, label: string): string | undefined {
  if (value === undefined) return undefined;
  return requireString(value, label);
}

/**
 * LongMemEval-S rows, in canonical id order.
 *
 * The official file is a JSON array; the order the protocol requires is stability across arms,
 * and sorting by id delivers it even when two arms read the same file through different tools.
 * The `_abs` suffix is the official abstention marker, read from the id exactly as the official
 * evaluator reads it.
 */
export function longMemEvalTasks(document: unknown): readonly LongMemEvalTask[] {
  const entries = requireArray(document, 'longmemeval');
  const seen = new Set<string>();
  const tasks: LongMemEvalTask[] = [];
  for (const entry of entries) {
    const row = requireRecord(entry, 'longmemeval entry');
    const id = requireString(row['question_id'], 'longmemeval.question_id');
    if (seen.has(id)) throw new RangeError(`longmemeval: duplicate question_id '${id}'`);
    seen.add(id);
    const rawType = row['question_type'];
    if (typeof rawType !== 'string' || !(LONG_MEM_EVAL_QUESTION_TYPES as readonly string[]).includes(rawType)) {
      throw new RangeError(`longmemeval ${id}: unknown question_type ${String(rawType)}`);
    }
    const question = requireString(row['question'], `longmemeval ${id}.question`);
    const rawAnswer = row['answer'];
    if (typeof rawAnswer !== 'string' && typeof rawAnswer !== 'number') {
      throw new RangeError(`longmemeval ${id}.answer: expected string or number`);
    }
    const answer = String(rawAnswer).trim();
    if (answer === '') throw new RangeError(`longmemeval ${id}.answer: expected non-empty answer`);
    const questionDate = requireString(row['question_date'], `longmemeval ${id}.question_date`);
    const sessions = requireArray(row['haystack_sessions'], `longmemeval ${id}.haystack_sessions`);
    const dates = requireArray(row['haystack_dates'], `longmemeval ${id}.haystack_dates`);
    const sessionIds = requireArray(row['haystack_session_ids'], `longmemeval ${id}.haystack_session_ids`);
    if (sessions.length !== dates.length || sessions.length !== sessionIds.length) {
      throw new RangeError(`longmemeval ${id}: haystack sessions, dates and ids must align`);
    }
    const evidenceRaw = row['answer_session_ids'];
    let evidenceSessionIds: string[] = [];
    if (evidenceRaw !== undefined) {
      evidenceSessionIds = requireArray(evidenceRaw, `longmemeval ${id}.answer_session_ids`).map((value, index) =>
        requireString(value, `longmemeval ${id}.answer_session_ids[${String(index)}]`),
      );
    }
    const history: LongMemEvalHistoryMessage[] = [];
    for (let index = 0; index < sessions.length; index += 1) {
      const sessionMessages = requireArray(sessions[index], `longmemeval ${id}.session[${String(index)}]`);
      const at = requireString(dates[index], `longmemeval ${id}.date[${String(index)}]`);
      const sessionId = requireString(sessionIds[index], `longmemeval ${id}.session_id[${String(index)}]`);
      for (const message of sessionMessages) {
        const record = requireRecord(message, `longmemeval ${id}.message`);
        const role = record['role'];
        if (role !== 'user' && role !== 'assistant') {
          throw new RangeError(`longmemeval ${id}.message.role: expected user or assistant`);
        }
        const content = requireString(record['content'], `longmemeval ${id}.message.content`);
        history.push({ role, content, at, sessionId });
      }
    }
    tasks.push({
      id,
      benchmark: LONG_MEM_EVAL_LANE,
      questionType: rawType as LongMemEvalQuestionType,
      question,
      answer,
      questionDate,
      abstention: id.includes('_abs'),
      history,
      evidenceSessionIds,
    });
  }
  tasks.sort((a, b) => (a.id < b.id ? -1 : 1));
  return tasks;
}

/**
 * LoCoMo samples, in canonical sample-id order with the official question order preserved.
 *
 * `conversation` is a flat object whose session arrays are `session_<n>` and whose timestamps are
 * `session_<n>_date_time`. The released file carries timestamp keys for sessions whose arrays are
 * absent; only keys with an array value are sessions, and each of those must carry its timestamp.
 * `speaker_a` is the user and `speaker_b` the assistant, which is how the two speakers map to the
 * role field without losing the speaker's name.
 */
export function locomoTasks(document: unknown): readonly LocomoTask[] {
  const samples = requireArray(document, 'locomo');
  const seenSamples = new Set<string>();
  const tasks: LocomoTask[] = [];
  for (const sample of samples) {
    const record = requireRecord(sample, 'locomo sample');
    const sampleId = requireString(record['sample_id'], 'locomo.sample_id');
    if (seenSamples.has(sampleId)) throw new RangeError(`locomo: duplicate sample_id '${sampleId}'`);
    seenSamples.add(sampleId);
    const conversation = requireRecord(record['conversation'], `locomo ${sampleId}.conversation`);
    const speakerA = requireString(conversation['speaker_a'], `locomo ${sampleId}.speaker_a`);
    const speakerB = requireString(conversation['speaker_b'], `locomo ${sampleId}.speaker_b`);
    const sessionKeys = Object.keys(conversation)
      .filter((key) => /^session_\d+$/.test(key))
      .sort((a, b) => Number(a.slice('session_'.length)) - Number(b.slice('session_'.length)));
    const history: LocomoHistoryMessage[] = [];
    for (const key of sessionKeys) {
      const number = Number(key.slice('session_'.length));
      const messages = requireArray(conversation[key], `locomo ${sampleId}.${key}`);
      const at = requireString(conversation[`session_${String(number)}_date_time`], `locomo ${sampleId}.${key}_date_time`);
      for (const message of messages) {
        const entry = requireRecord(message, `locomo ${sampleId}.${key}.message`);
        const speaker = requireString(entry['speaker'], `locomo ${sampleId}.${key}.message.speaker`);
        if (speaker !== speakerA && speaker !== speakerB) {
          throw new RangeError(`locomo ${sampleId}.${key}: unknown speaker '${speaker}'`);
        }
        const diaId = requireString(entry['dia_id'], `locomo ${sampleId}.${key}.message.dia_id`);
        const content = requireString(entry['text'], `locomo ${sampleId}.${key}.message.text`);
        const caption = optionalString(entry['blip_caption'], `locomo ${sampleId}.${key}.message.blip_caption`);
        const role = speaker === speakerA ? 'user' : 'assistant';
        history.push(
          caption === undefined
            ? { role, content, at, sessionId: key, diaId, speaker }
            : { role, content, at, sessionId: key, diaId, speaker, caption },
        );
      }
    }
    const qa = requireArray(record['qa'], `locomo ${sampleId}.qa`);
    for (let index = 0; index < qa.length; index += 1) {
      const item = requireRecord(qa[index], `locomo ${sampleId}.qa[${String(index)}]`);
      const question = requireString(item['question'], `locomo ${sampleId}.qa[${String(index)}].question`);
      const rawCategory = item['category'];
      if (
        typeof rawCategory !== 'number' ||
        !Number.isInteger(rawCategory) ||
        !(LOCOMO_CATEGORIES as readonly number[]).includes(rawCategory)
      ) {
        throw new RangeError(`locomo ${sampleId}.qa[${String(index)}].category: expected 1..5`);
      }
      const category = rawCategory as LocomoCategory;
      const evidence = requireArray(item['evidence'], `locomo ${sampleId}.qa[${String(index)}].evidence`).map(
        (value, evidenceIndex) =>
          requireString(value, `locomo ${sampleId}.qa[${String(index)}].evidence[${String(evidenceIndex)}]`),
      );
      const answer = category === 5 ? '' : requireString(item['answer'], `locomo ${sampleId}.qa[${String(index)}].answer`);
      const adversarialAnswer = optionalString(
        item['adversarial_answer'],
        `locomo ${sampleId}.qa[${String(index)}].adversarial_answer`,
      );
      tasks.push({
        id: `${sampleId}:q${String(index)}`,
        benchmark: LOCOMO_LANE,
        sampleId,
        index,
        category,
        question,
        answer,
        ...(adversarialAnswer === undefined ? {} : { adversarialAnswer }),
        evidence,
        history,
      });
    }
  }
  return tasks;
}

/** LongMemEval-S history lines: session identifier and timestamp travel with every turn. */
function renderLongMemEvalMessage(message: LongMemEvalHistoryMessage): string {
  return `[${message.at}] (${message.sessionId}) ${message.role}: ${message.content}`;
}

/** LoCoMo history lines: dialogue id, timestamp, speaker name and an optional image caption. */
function renderLocomoMessage(message: LocomoHistoryMessage): string {
  const caption = message.caption === undefined ? '' : ` [image: ${message.caption}]`;
  return `[${message.diaId} @ ${message.at}] ${message.speaker}: ${message.content}${caption}`;
}

function renderPack(pack: MemoryLanePack): string[] {
  return pack.rendered.trim() === '' ? [] : ['', 'Memory notes:', pack.rendered.trim()];
}

/**
 * What evidence a memory-lane prompt shows besides its notes.
 *
 * `transcript` is every lane's published setting: the full conversation is in the prompt and the pack
 * rides beside it. `memory-only` withholds the transcript so the rendered notes are the only evidence
 * the answer sees. The second mode is a treatment, not a scoring rule: the official benchmarks give
 * the model the transcript, so an accuracy read under `memory-only` is a mechanism reading (how much
 * the notes alone carry, at what prompt cost), never a leaderboard cell.
 */
export type MemoryLaneEvidence = 'transcript' | 'memory-only';

/** The notes block of a memory-only prompt; an empty pack says so rather than leaving the section bare. */
export function renderMemoryOnlyNotes(pack: MemoryLanePack): string {
  return pack.rendered.trim() === '' ? '(no notes were retrieved)' : pack.rendered.trim();
}

/**
 * How the answer is asked for: free-form prose (`plain`) or the shortest answer phrase (`concise`).
 *
 * The style is part of the harness, not of the retriever: LoCoMo's official metric is a token F1
 * against a short gold phrase, so an answer that states the right fact in a full sentence is scored
 * on precision against words the gold never had. R378's LoCoMo arms answered correctly and lost
 * between 0.15 and 0.67 F1 to explanation, which is a property of how the harness used the reply
 * rather than of what it remembered. The style is declared on the arm preset and recorded through
 * the arm name, so a `concise` reading is only ever compared with another `concise` reading.
 */
export type AnswerStyle = 'plain' | 'concise' | 'rehearsal';

/** The sentence a `concise` prompt carries above `Answer:`; identical in both lanes and both evidence modes. */
export const CONCISE_ANSWER_NOTE =
  'Answer with only the shortest words or phrase that answers the question, taken from the text above. Do not write a sentence or explanation.';

/**
 * The rehearsal instruction (R503): extract the dated evidence, then reason over that list.
 *
 * This is the paper's Chain-of-Note reading strategy (LongMemEval, Figure 13: "first extract all the
 * relevant information, and then reason over the information to get the answer") adapted to the
 * notes-only prompt. It adds no model call and changes no note, retrieval or pack byte: only the
 * sentence above the answer marker and the marker itself. The prompt asks for the final answer on
 * its own `Answer:` line so the scorer compares the answer rather than the scratchpad; a long
 * rehearsal that happens to quote the gold value and then answers wrongly is scored wrong.
 */
export const REHEARSAL_ANSWER_NOTE =
  'First write a short evidence list: for each note above that bears on the question, quote its date and the fact it states, one per line. Then reason step by step over that list: when counting, list every matching item once and count the list; when ordering events, sort them by date; when a later dated note updates an earlier value, prefer the later one. Finish with a final line that begins with "Answer:" and then only the short answer.';

/** The closing marker pair a style appends below the question; identical in both lanes. */
function answerTail(style: AnswerStyle): readonly string[] {
  if (style === 'concise') return [CONCISE_ANSWER_NOTE, 'Answer:'];
  if (style === 'rehearsal') return [REHEARSAL_ANSWER_NOTE, 'Answer (step by step):'];
  return ['Answer:'];
}

export function renderLongMemEvalPrompt(
  task: LongMemEvalTask,
  pack: MemoryLanePack,
  evidence: MemoryLaneEvidence = 'transcript',
  style: AnswerStyle = 'plain',
): string {
  const tail = answerTail(style);
  if (evidence === 'memory-only') {
    return [
      'You are answering a question about a long conversation between a user and an assistant, using only notes remembered from it.',
      '',
      'Memory notes:',
      renderMemoryOnlyNotes(pack),
      '',
      `Question (asked at ${task.questionDate}): ${task.question}`,
      ...tail,
    ].join('\n');
  }
  const lines = [
    'You are answering a question about a long conversation between a user and an assistant.',
    '',
    'Conversation history:',
    ...task.history.map(renderLongMemEvalMessage),
    ...renderPack(pack),
    '',
    `Question (asked at ${task.questionDate}): ${task.question}`,
    ...tail,
  ];
  return lines.join('\n');
}

export function renderLocomoPrompt(
  task: LocomoTask,
  pack: MemoryLanePack,
  evidence: MemoryLaneEvidence = 'transcript',
  style: AnswerStyle = 'plain',
): string {
  const tail = answerTail(style);
  if (evidence === 'memory-only') {
    return [
      'You are answering a question about a long conversation between two people, using only notes remembered from it.',
      '',
      'Memory notes:',
      renderMemoryOnlyNotes(pack),
      '',
      `Question: ${task.question}`,
      ...tail,
    ].join('\n');
  }
  const lines = [
    'You are answering a question about a long conversation between two people.',
    '',
    'Conversation history:',
    ...task.history.map(renderLocomoMessage),
    ...renderPack(pack),
    '',
    `Question: ${task.question}`,
    ...tail,
  ];
  return lines.join('\n');
}

/**
 * A final `Answer:` line. Bold pairs are removed from the line before matching, so `**Answer:** x`
 * and `Answer: **x**` both read as `Answer: x` without a second pattern for each placement.
 */
const REHEARSAL_ANSWER_LINE = /^\s*answer\s*[:\uff1a]\s*(.*)$/i;

/**
 * A reply that is empty or whitespace carries no answer; everything else is trimmed and kept.
 *
 * The protocol separates "could not parse" from "scored false", and blank output is the first.
 * No answer shape is imposed for `plain` and `concise` because both lanes accept free-form text.
 * A `rehearsal` reply carries a scratchpad before its final answer, so only the text after the
 * last line that begins with `Answer:` is scored; a reply with no such line is scored as written,
 * so a model that ignores the format is neither dropped nor given credit for its scratchpad.
 */
export function parseMemoryLaneCandidate(
  raw: string,
  style: AnswerStyle = 'plain',
): MemoryLaneCandidate | undefined {
  if (style === 'rehearsal') {
    const lines = raw.split(/\r?\n/);
    for (let index = lines.length - 1; index >= 0; index -= 1) {
      const line = lines[index]!.replace(/\*\*/g, '');
      const match = REHEARSAL_ANSWER_LINE.exec(line);
      if (match === null) continue;
      const text = match[1]!.trim();
      if (text !== '') return { text };
    }
  }
  const text = raw.trim();
  return text === '' ? undefined : { text };
}

/** The shared Porter stemmer; re-exported under the name this module has always used. */
export { stemToken as porterStem };

const ASCII_PUNCTUATION = new Set('!"#$%&\'()*+,-./:;<=>?@[\\]^_`{|}~');

/** LoCoMo's `normalize_answer`, including its comma strip and its added `and` article. */
export function normalizeLocomoAnswer(text: string): string {
  let stripped = '';
  for (const character of text.replace(/,/g, '').toLowerCase()) {
    if (!ASCII_PUNCTUATION.has(character)) stripped += character;
  }
  return stripped
    .replace(/\b(a|an|the|and)\b/g, ' ')
    .split(/\s+/)
    .filter((token) => token !== '')
    .join(' ');
}

function locomoStemTokens(text: string): readonly string[] {
  const normalized = normalizeLocomoAnswer(text);
  if (normalized === '') return [];
  return normalized.split(' ').map(stemToken);
}

/** LoCoMo's single-answer `f1_score`: multiset token overlap after stemming. */
export function locomoTokenF1(prediction: string, gold: string): number {
  const predicted = locomoStemTokens(prediction);
  const expected = locomoStemTokens(gold);
  if (predicted.length === 0 || expected.length === 0) return 0;
  const remaining = new Map<string, number>();
  for (const token of expected) remaining.set(token, (remaining.get(token) ?? 0) + 1);
  let overlap = 0;
  for (const token of predicted) {
    const count = remaining.get(token) ?? 0;
    if (count > 0) {
      overlap += 1;
      remaining.set(token, count - 1);
    }
  }
  if (overlap === 0) return 0;
  const precision = overlap / predicted.length;
  const recall = overlap / expected.length;
  return (2 * precision * recall) / (precision + recall);
}

/** LoCoMo's multi-answer `f1`: split both sides on commas, score each gold by its best match. */
export function locomoMultiAnswerF1(prediction: string, gold: string): number {
  const predictions = prediction.split(',').map((part) => part.trim());
  const golds = gold.split(',').map((part) => part.trim());
  let total = 0;
  for (const goldPart of golds) {
    let best = 0;
    for (const predictionPart of predictions) {
      const score = locomoTokenF1(predictionPart, goldPart);
      if (score > best) best = score;
    }
    total += best;
  }
  return total / golds.length;
}

/**
 * The published item metric for one LoCoMo question, by category.
 *
 * Category 5 is the adversarial subset with no gold answer: the official evaluator scores an
 * abstention phrase as 1 and everything else as 0. Category 3 keeps only the text before the first
 * semicolon in its gold answer. Category 1 splits sub-answers on commas; categories 2, 3 and 4 use
 * the single-answer token F1.
 */
export function locomoItemMetric(task: LocomoTask, prediction: string): number {
  if (task.category === 5) return /no information available|not mentioned/i.test(prediction) ? 1 : 0;
  const gold = task.category === 3 ? task.answer.split(';')[0]!.trim() : task.answer;
  if (task.category === 1) return locomoMultiAnswerF1(prediction, gold);
  return locomoTokenF1(prediction, gold);
}

/** The adapter's declared binarisation of the continuous LoCoMo metric. */
export function scoreLocomoCandidate(task: LocomoTask, candidate: MemoryLaneCandidate): boolean {
  return locomoItemMetric(task, candidate.text) >= LOCOMO_CORRECT_THRESHOLD;
}

/** Lowercased alphanumeric words; punctuation and repeated whitespace collapse to single spaces. */
export function normalizeLongMemEvalAnswer(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

const ABSTENTION_MARKERS = [
  'unanswerable',
  'cannot be answered',
  'cannot answer',
  'not enough information',
  'insufficient information',
  'incomplete',
  'no information',
  'not mentioned',
  'unknown',
  "don't know",
  'do not know',
] as const;

function firstNumber(text: string): number | undefined {
  const match = /\d+/.exec(text);
  return match === null ? undefined : Number(match[0]);
}

/**
 * Offline strict check for LongMemEval-S, never presented as the official judge.
 *
 * It accepts a response that equals or contains the normalized gold answer, and for
 * temporal-reasoning items it applies the official judge's off-by-one-day tolerance on the first
 * numeric value. Abstention items pass when the response states that the information is missing.
 * Everything else defers to `longMemEvalJudgePrompt`.
 */
export function longMemEvalDeterministicCheck(task: LongMemEvalTask, candidate: MemoryLaneCandidate): boolean {
  const text = candidate.text.trim();
  if (text === '') return false;
  const lowered = text.toLowerCase();
  if (task.abstention) return ABSTENTION_MARKERS.some((marker) => lowered.includes(marker));
  const gold = normalizeLongMemEvalAnswer(task.answer);
  const predicted = normalizeLongMemEvalAnswer(text);
  if (gold === '' || predicted === '') return false;
  if (predicted === gold || predicted.includes(gold)) return true;
  if (task.questionType === 'temporal-reasoning') {
    const expected = firstNumber(gold);
    const actual = firstNumber(predicted);
    if (expected !== undefined && actual !== undefined) return Math.abs(expected - actual) <= 1;
  }
  return false;
}

/** The official answer-check prompt, one template per question type plus the abstention branch. */
export function longMemEvalJudgePrompt(task: LongMemEvalTask, candidate: MemoryLaneCandidate): string {
  if (task.abstention) {
    return (
      'I will give you an unanswerable question, an explanation, and a response from a model. Please answer yes if ' +
      'the model correctly identifies the question as unanswerable. The model could say that the information is ' +
      'incomplete, or some other information is given but the asked information is not.\n\n' +
      `Question: ${task.question}\n\nExplanation: ${task.answer}\n\nModel Response: ${candidate.text}\n\n` +
      'Does the model correctly identify the question as unanswerable? Answer yes or no only.'
    );
  }
  const common =
    'I will give you a question, a correct answer, and a response from a model. Please answer yes if the response ' +
    'contains the correct answer. Otherwise, answer no.';
  if (task.questionType === 'single-session-preference') {
    return (
      'I will give you a question, a rubric for desired personalized response, and a response from a model. Please ' +
      'answer yes if the response satisfies the desired response. Otherwise, answer no. The model does not need to ' +
      'reflect all the points in the rubric. The response is correct as long as it recalls and utilizes the user\'s ' +
      `personal information correctly.\n\nQuestion: ${task.question}\n\nRubric: ${task.answer}\n\n` +
      `Model Response: ${candidate.text}\n\nIs the model response correct? Answer yes or no only.`
    );
  }
  if (task.questionType === 'temporal-reasoning') {
    return (
      `${common} If the response is equivalent to the correct answer or contains all the intermediate steps to get ` +
      'the correct answer, you should also answer yes. If the response only contains a subset of the information ' +
      'required by the answer, answer no. In addition, do not penalize off-by-one errors for the number of days. ' +
      'If the question asks for the number of days/weeks/months, etc., and the model makes off-by-one errors (e.g., ' +
      `predicting 19 days when the answer is 18), the model's response is still correct.\n\nQuestion: ${task.question}\n\n` +
      `Correct Answer: ${task.answer}\n\nModel Response: ${candidate.text}\n\nIs the model response correct? Answer yes or no only.`
    );
  }
  if (task.questionType === 'knowledge-update') {
    return (
      `${common} If the response contains some previous information along with an updated answer, the response should ` +
      `be considered as correct as long as the updated answer is the required answer.\n\nQuestion: ${task.question}\n\n` +
      `Correct Answer: ${task.answer}\n\nModel Response: ${candidate.text}\n\nIs the model response correct? Answer yes or no only.`
    );
  }
  return (
    `${common} If the response is equivalent to the correct answer or contains all the intermediate steps to get the ` +
    'correct answer, you should also answer yes. If the response only contains a subset of the information required ' +
    `for the answer, answer no.\n\nQuestion: ${task.question}\n\nCorrect Answer: ${task.answer}\n\n` +
    `Model Response: ${candidate.text}\n\nIs the model response correct? Answer yes or no only.`
  );
}

export function scoreLongMemEvalCandidate(task: LongMemEvalTask, candidate: MemoryLaneCandidate): boolean {
  return longMemEvalDeterministicCheck(task, candidate);
}

export function longMemEvalStrata(task: LongMemEvalTask): readonly string[] {
  return [`benchmark:${task.benchmark}`, `question-type:${task.questionType}`, `abstention:${task.abstention ? 'yes' : 'no'}`];
}

export function locomoStrata(task: LocomoTask): readonly string[] {
  return [`benchmark:${task.benchmark}`, `category:${String(task.category)}`];
}

export function createLongMemEvalAdapter(
  corpus: readonly LongMemEvalTask[],
): LaneAdapter<LongMemEvalTask, MemoryLaneCandidate, MemoryLanePack> {
  return {
    load: async () => corpus,
    prompt: renderLongMemEvalPrompt,
    parse: parseMemoryLaneCandidate,
    score: async (task, candidate) => scoreLongMemEvalCandidate(task, candidate),
    strata: longMemEvalStrata,
  };
}

export function createLocomoAdapter(corpus: readonly LocomoTask[]): LaneAdapter<LocomoTask, MemoryLaneCandidate, MemoryLanePack> {
  return {
    load: async () => corpus,
    prompt: renderLocomoPrompt,
    parse: parseMemoryLaneCandidate,
    score: async (task, candidate) => scoreLocomoCandidate(task, candidate),
    strata: locomoStrata,
  };
}

/**
 * The deterministic contract readback over the committed samples.
 *
 * Counts are measured from the fixtures on every call; no number is typed into the module. The
 * verdicts are equality tests over those counts, so a fixture that stops parsing, a scorer that
 * stops agreeing with the official arithmetic, or a prompt that drops the pack turns the record
 * red instead of silently passing.
 */
export type MemoryLaneReadback = {
  readonly schema: typeof MEMORY_LANE_SCHEMA;
  readonly metric: typeof MEMORY_LANE_METRIC;
  readonly source: {
    readonly longMemEval: { readonly file: string; readonly bytes: number; readonly sha256: string };
    readonly locomo: { readonly file: string; readonly bytes: number; readonly sha256: string };
  };
  readonly reading: {
    readonly longMemEval: {
      readonly tasks: number;
      readonly messages: number;
      readonly sessions: number;
      readonly abstentions: number;
      readonly questionTypes: readonly { readonly type: string; readonly count: number }[];
    };
    readonly locomo: {
      readonly samples: number;
      readonly tasks: number;
      readonly messages: number;
      readonly sessions: number;
      readonly categories: readonly { readonly category: number; readonly count: number }[];
    };
    readonly scoring: {
      readonly longMemEvalGold: number;
      readonly longMemEvalWrong: number;
      readonly judgePrompts: number;
      readonly locomoGold: number;
      readonly locomoWrong: number;
      readonly locomoPartialF1: number;
    };
    readonly contract: {
      readonly methods: number;
      readonly orderStable: boolean;
      readonly promptsChecked: number;
      readonly promptFailures: number;
    };
  };
  readonly verdicts: Readonly<Record<string, boolean>>;
  readonly replicationVerified: boolean;
  readonly limitations: readonly string[];
};

function sha256Hex(text: string): string {
  return createHash('sha256').update(text, 'utf8').digest('hex');
}

function parseFixtureText(text: string, label: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    throw new RangeError(`${label}: not JSON`);
  }
}

function canonicalTypeCounts(tasks: readonly LongMemEvalTask[]): readonly { type: string; count: number }[] {
  const counts = new Map<string, number>();
  for (const type of LONG_MEM_EVAL_QUESTION_TYPES) counts.set(type, 0);
  for (const task of tasks) counts.set(task.questionType, counts.get(task.questionType)! + 1);
  return LONG_MEM_EVAL_QUESTION_TYPES.map((type) => ({ type, count: counts.get(type)! }));
}

function canonicalCategoryCounts(tasks: readonly LocomoTask[]): readonly { category: number; count: number }[] {
  return LOCOMO_CATEGORIES.map((category) => ({
    category,
    count: tasks.filter((task) => task.category === category).length,
  }));
}

function round4(value: number): number {
  return Math.round(value * 10000) / 10000;
}

export function buildMemoryLaneReadback(longMemEvalText: string, locomoText: string): MemoryLaneReadback {
  assertNoDownstreamDomainWords(longMemEvalText, 'longmemeval fixture');
  assertNoDownstreamDomainWords(locomoText, 'locomo fixture');
  const longMemEntries = requireArray(parseFixtureText(longMemEvalText, 'longmemeval fixture'), 'longmemeval fixture');
  const locomoEntries = requireArray(parseFixtureText(locomoText, 'locomo fixture'), 'locomo fixture');
  const longMemEval = longMemEvalTasks(longMemEntries);
  const locomo = locomoTasks(locomoEntries);
  if (longMemEval.length === 0) throw new RangeError('longmemeval fixture: expected at least one task');
  if (locomo.length === 0) throw new RangeError('locomo fixture: expected at least one task');
  const reversed = longMemEvalTasks([...longMemEntries].reverse());
  const sameOrder = JSON.stringify(longMemEval.map((task) => task.id)) === JSON.stringify(reversed.map((task) => task.id));

  const promptPack: MemoryLanePack = { rendered: 'Rule: prefer the answer dated after the user changed jobs.', ids: ['k1'] };
  let promptsChecked = 0;
  let promptFailures = 0;
  for (const task of longMemEval) {
    const empty = renderLongMemEvalPrompt(task, { rendered: '', ids: [] });
    const repeated = renderLongMemEvalPrompt(task, { rendered: '', ids: [] });
    const packed = renderLongMemEvalPrompt(task, promptPack);
    const packIndex = packed.indexOf(promptPack.rendered);
    const questionIndex = packed.lastIndexOf(task.question);
    promptsChecked += 1;
    promptFailures += Number(empty !== repeated);
    promptFailures += Number(empty.includes('Memory notes:'));
    promptFailures += Number(packIndex < 0);
    promptFailures += Number(questionIndex < 0);
    promptFailures += Number(packIndex > questionIndex);
  }
  for (const task of locomo) {
    const empty = renderLocomoPrompt(task, { rendered: '', ids: [] });
    const repeated = renderLocomoPrompt(task, { rendered: '', ids: [] });
    const packed = renderLocomoPrompt(task, promptPack);
    const packIndex = packed.indexOf(promptPack.rendered);
    const questionIndex = packed.lastIndexOf(task.question);
    promptsChecked += 1;
    promptFailures += Number(empty !== repeated);
    promptFailures += Number(empty.includes('Memory notes:'));
    promptFailures += Number(packIndex < 0);
    promptFailures += Number(questionIndex < 0);
    promptFailures += Number(packIndex > questionIndex);
  }

  const parsedBlank = parseMemoryLaneCandidate('   \n');
  const parsedHello = parseMemoryLaneCandidate('  hello world ');
  let judgePrompts = 0;
  let judgeFailures = 0;
  let longMemEvalGold = 0;
  let longMemEvalWrong = 0;
  for (const task of longMemEval) {
    longMemEvalGold += Number(longMemEvalDeterministicCheck(task, { text: task.answer }));
    longMemEvalWrong += Number(longMemEvalDeterministicCheck(task, { text: 'zzz-unrelated-token' }));
    const prompt = longMemEvalJudgePrompt(task, { text: 'probe response' });
    judgePrompts += 1;
    judgeFailures += Number(!prompt.includes(task.question));
    judgeFailures += Number(!prompt.includes(task.answer));
    judgeFailures += Number(!prompt.includes('probe response'));
  }
  let locomoGold = 0;
  let locomoWrong = 0;
  let evidenceResolved = 0;
  let evidenceTotal = 0;
  for (const task of locomo) {
    const goldPrediction = task.category === 5 ? 'No information available' : task.answer;
    locomoGold += Number(locomoItemMetric(task, goldPrediction) === 1);
    locomoWrong += Number(locomoItemMetric(task, 'zzz-unrelated-token') === 0);
    const diaIds = new Set(task.history.map((message) => message.diaId));
    for (const evidenceId of task.evidence) {
      evidenceTotal += 1;
      evidenceResolved += Number(diaIds.has(evidenceId));
    }
  }
  const firstLocomo = locomo[0]!;
  const partial = locomoItemMetric(firstLocomo, 'Adoption');
  const contract = createLongMemEvalAdapter(longMemEval);
  const locomoAdapter = createLocomoAdapter(locomo);
  const methodNames = ['load', 'parse', 'prompt', 'score', 'strata'] as const;
  let methods = 0;
  for (const name of methodNames) {
    methods += Number(typeof contract[name] === 'function');
    methods += Number(typeof locomoAdapter[name] === 'function');
  }

  const longMemMessageCount = longMemEval.reduce((sum, task) => sum + task.history.length, 0);
  const longMemSessionCount = new Set(longMemEval.flatMap((task) => task.history.map((message) => message.sessionId))).size;
  const longMemAbstentions = longMemEval.filter((task) => task.abstention).length;
  const locomoSamples = new Set(locomo.map((task) => task.sampleId)).size;
  const locomoMessageCount = locomo[0]!.history.length;
  const locomoSessionCount = new Set(locomo[0]!.history.map((message) => message.sessionId)).size;
  const locomoCategories = canonicalCategoryCounts(locomo);

  const verdicts = {
    longMemEvalReads:
      JSON.stringify([longMemEval.length, longMemMessageCount, longMemSessionCount, longMemAbstentions]) ===
      JSON.stringify([6, 30, 8, 0]),
    longMemEvalOrderStable: sameOrder,
    longMemEvalGoldScores: longMemEvalGold === longMemEval.length,
    longMemEvalWrongRejected: longMemEvalWrong === 0,
    longMemEvalJudgePrompts: judgeFailures + (longMemEval.length - judgePrompts) === 0,
    promptDeterminismHolds: promptFailures === 0,
    replyParsingHolds: JSON.stringify([parsedBlank, parsedHello]) === JSON.stringify([undefined, { text: 'hello world' }]),
    locomoReads:
      JSON.stringify([locomoSamples, locomo.length, locomoMessageCount, locomoSessionCount]) === JSON.stringify([1, 5, 419, 19]),
    locomoEvidenceResolves: evidenceResolved === evidenceTotal,
    locomoGoldSelfScores: locomoGold === locomo.length,
    locomoWrongRejected: locomoWrong === locomo.length,
    locomoPartialScoreMatches: Math.abs(partial - 2 / 3) < 1e-9,
    protocolContractComplete: methods === methodNames.length * 2,
  };
  const verdictValues = Object.values(verdicts);
  const allVerdictsHold = verdictValues.filter((value) => value).length === verdictValues.length;
  return {
    schema: MEMORY_LANE_SCHEMA,
    metric: MEMORY_LANE_METRIC,
    source: {
      longMemEval: {
        file: 'eval/fixtures/lanes/longmemeval-oracle-sample.json',
        bytes: Buffer.byteLength(longMemEvalText, 'utf8'),
        sha256: sha256Hex(longMemEvalText),
      },
      locomo: {
        file: 'eval/fixtures/lanes/locomo-sample.json',
        bytes: Buffer.byteLength(locomoText, 'utf8'),
        sha256: sha256Hex(locomoText),
      },
    },
    reading: {
      longMemEval: {
        tasks: longMemEval.length,
        messages: longMemMessageCount,
        sessions: longMemSessionCount,
        abstentions: longMemAbstentions,
        questionTypes: canonicalTypeCounts(longMemEval),
      },
      locomo: {
        samples: locomoSamples,
        tasks: locomo.length,
        messages: locomoMessageCount,
        sessions: locomoSessionCount,
        categories: locomoCategories,
      },
      scoring: {
        longMemEvalGold,
        longMemEvalWrong,
        judgePrompts,
        locomoGold,
        locomoWrong,
        locomoPartialF1: round4(partial),
      },
      contract: {
        methods,
        orderStable: sameOrder,
        promptsChecked,
        promptFailures,
      },
    },
    verdicts,
    replicationVerified: allVerdictsHold,
    limitations: [
      'The committed samples are real public subsets, not the full splits: LongMemEval-S has 6 questions and LoCoMo has one 19-session conversation with 5 questions.',
      'LongMemEval-S scoring here is a deterministic strict-containment pre-check, not the official LLM judge; the official judge prompts are ported for a paid dispatch.',
      'LoCoMo correctness is binarised at F1 >= 0.5 for the lane contract; the published item metric stays continuous in locomoItemMetric.',
      'No model, embedding or network is called, and no leaderboard cell is claimed.',
      'The official datasets are not redistributed in full; only the committed fixture files are read.',
    ],
  };
}

/** One output line per reading, followed by every verdict and the replication footer. */
export function memoryLaneReadbackLines(record: MemoryLaneReadback): string[] {
  const lines = [
    `metric: ${record.metric}`,
    `source: longmem=${record.source.longMemEval.sha256}/${String(record.source.longMemEval.bytes)} locomo=${record.source.locomo.sha256}/${String(record.source.locomo.bytes)}`,
    `longmemeval: tasks=${String(record.reading.longMemEval.tasks)} messages=${String(record.reading.longMemEval.messages)} sessions=${String(record.reading.longMemEval.sessions)} abstentions=${String(record.reading.longMemEval.abstentions)} types=${record.reading.longMemEval.questionTypes.map((row) => `${row.type}:${String(row.count)}`).join(',')}`,
    `locomo: samples=${String(record.reading.locomo.samples)} tasks=${String(record.reading.locomo.tasks)} messages=${String(record.reading.locomo.messages)} sessions=${String(record.reading.locomo.sessions)} categories=${record.reading.locomo.categories.map((row) => `${String(row.category)}:${String(row.count)}`).join(',')}`,
    `scoring: longmemGold=${String(record.reading.scoring.longMemEvalGold)} longmemWrong=${String(record.reading.scoring.longMemEvalWrong)} judgePrompts=${String(record.reading.scoring.judgePrompts)} locomoGold=${String(record.reading.scoring.locomoGold)} locomoWrong=${String(record.reading.scoring.locomoWrong)} partialF1=${String(record.reading.scoring.locomoPartialF1)}`,
    `contract: methods=${String(record.reading.contract.methods)} orderStable=${String(record.reading.contract.orderStable)} promptsChecked=${String(record.reading.contract.promptsChecked)} promptFailures=${String(record.reading.contract.promptFailures)}`,
  ];
  for (const [key, value] of Object.entries(record.verdicts)) lines.push(`verdict ${key}: ${String(value)}`);
  lines.push(`replication verified: ${String(record.replicationVerified)}`);
  return lines;
}
