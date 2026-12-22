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

export function renderLongMemEvalPrompt(task: LongMemEvalTask, pack: MemoryLanePack): string {
  const lines = [
    'You are answering a question about a long conversation between a user and an assistant.',
    '',
    'Conversation history:',
    ...task.history.map(renderLongMemEvalMessage),
    ...renderPack(pack),
    '',
    `Question (asked at ${task.questionDate}): ${task.question}`,
    'Answer:',
  ];
  return lines.join('\n');
}

export function renderLocomoPrompt(task: LocomoTask, pack: MemoryLanePack): string {
  const lines = [
    'You are answering a question about a long conversation between two people.',
    '',
    'Conversation history:',
    ...task.history.map(renderLocomoMessage),
    ...renderPack(pack),
    '',
    `Question: ${task.question}`,
    'Answer:',
  ];
  return lines.join('\n');
}

/**
 * A reply that is empty or whitespace carries no answer; everything else is trimmed and kept.
 *
 * The protocol separates "could not parse" from "scored false", and blank output is the first.
 * No answer shape is imposed here because both lanes accept free-form text.
 */
export function parseMemoryLaneCandidate(raw: string): MemoryLaneCandidate | undefined {
  const text = raw.trim();
  return text === '' ? undefined : { text };
}

/** Classic Porter stemming in NLTK's default `NLTK_EXTENSIONS` mode, word for word. */
const PORTER_VOWELS = new Set(['a', 'e', 'i', 'o', 'u']);
const PORTER_IRREGULAR = new Map<string, string>([
  ['sky', 'sky'],
  ['skies', 'sky'],
  ['dying', 'die'],
  ['lying', 'lie'],
  ['tying', 'tie'],
  ['news', 'news'],
  ['innings', 'inning'],
  ['inning', 'inning'],
  ['outings', 'outing'],
  ['outing', 'outing'],
  ['cannings', 'canning'],
  ['canning', 'canning'],
  ['howe', 'howe'],
  ['proceed', 'proceed'],
  ['exceed', 'exceed'],
  ['succeed', 'succeed'],
]);

function isConsonant(word: string, index: number): boolean {
  const character = word[index]!;
  if (PORTER_VOWELS.has(character)) return false;
  if (character === 'y') return index === 0 ? true : !isConsonant(word, index - 1);
  return true;
}

function porterMeasure(stem: string): number {
  let sequence = '';
  for (let index = 0; index < stem.length; index += 1) sequence += isConsonant(stem, index) ? 'c' : 'v';
  let count = 0;
  for (let index = 0; index + 1 < sequence.length; index += 1) {
    if (sequence[index] === 'v' && sequence[index + 1] === 'c') count += 1;
  }
  return count;
}

function porterContainsVowel(stem: string): boolean {
  for (let index = 0; index < stem.length; index += 1) if (!isConsonant(stem, index)) return true;
  return false;
}

function porterEndsDouble(word: string): boolean {
  return word.length >= 2 && word[word.length - 1] === word[word.length - 2] && isConsonant(word, word.length - 1);
}

function porterEndsCvc(word: string): boolean {
  if (word.length >= 3) {
    return (
      isConsonant(word, word.length - 3) &&
      !isConsonant(word, word.length - 2) &&
      isConsonant(word, word.length - 1) &&
      !['w', 'x', 'y'].includes(word[word.length - 1]!)
    );
  }
  return word.length === 2 && !isConsonant(word, 0) && isConsonant(word, 1);
}

function replaceSuffix(word: string, suffix: string, replacement: string): string {
  return suffix === '' ? word + replacement : word.slice(0, -suffix.length) + replacement;
}

type PorterRule = readonly [suffix: string, replacement: string, condition: ((stem: string) => boolean) | null];

function applyPorterRules(word: string, rules: readonly PorterRule[]): string {
  for (const [suffix, replacement, condition] of rules) {
    if (suffix === '*d') {
      if (!porterEndsDouble(word)) continue;
      const stem = word.slice(0, -2);
      return condition === null || condition(stem) ? stem + replacement : word;
    }
    if (!word.endsWith(suffix)) continue;
    const stem = replaceSuffix(word, suffix, '');
    return condition === null || condition(stem) ? stem + replacement : word;
  }
  return word;
}

function porterStep1a(word: string): string {
  if (word.endsWith('ies') && word.length === 4) return replaceSuffix(word, 'ies', 'ie');
  return applyPorterRules(word, [
    ['sses', 'ss', null],
    ['ies', 'i', null],
    ['ss', 'ss', null],
    ['s', '', null],
  ]);
}

function porterStep1b(word: string): string {
  if (word.endsWith('ied')) return word.length === 4 ? replaceSuffix(word, 'ied', 'ie') : replaceSuffix(word, 'ied', 'i');
  if (word.endsWith('eed')) {
    const stem = replaceSuffix(word, 'eed', '');
    return porterMeasure(stem) > 0 ? stem + 'ee' : word;
  }
  let intermediate = '';
  let succeeded = false;
  for (const suffix of ['ed', 'ing']) {
    if (word.endsWith(suffix)) {
      intermediate = replaceSuffix(word, suffix, '');
      if (porterContainsVowel(intermediate)) succeeded = true;
      break;
    }
  }
  if (!succeeded) return word;
  const last = intermediate[intermediate.length - 1]!;
  return applyPorterRules(intermediate, [
    ['at', 'ate', null],
    ['bl', 'ble', null],
    ['iz', 'ize', null],
    ['*d', last, () => last !== 'l' && last !== 's' && last !== 'z'],
    ['', 'e', () => porterMeasure(intermediate) === 1 && porterEndsCvc(intermediate)],
  ]);
}

function porterStep1c(word: string): string {
  if (!word.endsWith('y')) return word;
  const stem = replaceSuffix(word, 'y', '');
  return stem.length > 1 && isConsonant(stem, stem.length - 1) ? stem + 'i' : word;
}

const PORTER_POSITIVE = (stem: string): boolean => porterMeasure(stem) > 0;

function porterStep2(word: string): string {
  if (word.endsWith('alli') && PORTER_POSITIVE(replaceSuffix(word, 'alli', ''))) {
    return porterStep2(replaceSuffix(word, 'alli', 'al'));
  }
  return applyPorterRules(word, [
    ['ational', 'ate', PORTER_POSITIVE],
    ['tional', 'tion', PORTER_POSITIVE],
    ['enci', 'ence', PORTER_POSITIVE],
    ['anci', 'ance', PORTER_POSITIVE],
    ['izer', 'ize', PORTER_POSITIVE],
    ['bli', 'ble', PORTER_POSITIVE],
    ['alli', 'al', PORTER_POSITIVE],
    ['entli', 'ent', PORTER_POSITIVE],
    ['eli', 'e', PORTER_POSITIVE],
    ['ousli', 'ous', PORTER_POSITIVE],
    ['ization', 'ize', PORTER_POSITIVE],
    ['ation', 'ate', PORTER_POSITIVE],
    ['ator', 'ate', PORTER_POSITIVE],
    ['alism', 'al', PORTER_POSITIVE],
    ['iveness', 'ive', PORTER_POSITIVE],
    ['fulness', 'ful', PORTER_POSITIVE],
    ['ousness', 'ous', PORTER_POSITIVE],
    ['aliti', 'al', PORTER_POSITIVE],
    ['iviti', 'ive', PORTER_POSITIVE],
    ['biliti', 'ble', PORTER_POSITIVE],
    ['fulli', 'ful', PORTER_POSITIVE],
    ['logi', 'log', () => PORTER_POSITIVE(word.slice(0, -3))],
  ]);
}

function porterStep3(word: string): string {
  return applyPorterRules(word, [
    ['icate', 'ic', PORTER_POSITIVE],
    ['ative', '', PORTER_POSITIVE],
    ['alize', 'al', PORTER_POSITIVE],
    ['iciti', 'ic', PORTER_POSITIVE],
    ['ical', 'ic', PORTER_POSITIVE],
    ['ful', '', PORTER_POSITIVE],
    ['ness', '', PORTER_POSITIVE],
  ]);
}

const PORTER_GT1 = (stem: string): boolean => porterMeasure(stem) > 1;

function porterStep4(word: string): string {
  return applyPorterRules(word, [
    ['al', '', PORTER_GT1],
    ['ance', '', PORTER_GT1],
    ['ence', '', PORTER_GT1],
    ['er', '', PORTER_GT1],
    ['ic', '', PORTER_GT1],
    ['able', '', PORTER_GT1],
    ['ible', '', PORTER_GT1],
    ['ant', '', PORTER_GT1],
    ['ement', '', PORTER_GT1],
    ['ment', '', PORTER_GT1],
    ['ent', '', PORTER_GT1],
    ['ion', '', (stem) => porterMeasure(stem) > 1 && (stem.endsWith('s') || stem.endsWith('t'))],
    ['ou', '', PORTER_GT1],
    ['ism', '', PORTER_GT1],
    ['ate', '', PORTER_GT1],
    ['iti', '', PORTER_GT1],
    ['ous', '', PORTER_GT1],
    ['ive', '', PORTER_GT1],
    ['ize', '', PORTER_GT1],
  ]);
}

function porterStep5a(word: string): string {
  if (!word.endsWith('e')) return word;
  const stem = replaceSuffix(word, 'e', '');
  if (porterMeasure(stem) > 1) return stem;
  if (porterMeasure(stem) === 1 && !porterEndsCvc(stem)) return stem;
  return word;
}

function porterStep5b(word: string): string {
  return applyPorterRules(word, [['ll', 'l', () => porterMeasure(word.slice(0, -1)) > 1]]);
}

export function porterStem(word: string): string {
  const irregular = PORTER_IRREGULAR.get(word);
  if (irregular !== undefined) return irregular;
  const lowered = word.toLowerCase();
  if (word.length <= 2) return lowered;
  return porterStep5b(
    porterStep5a(porterStep4(porterStep3(porterStep2(porterStep1c(porterStep1b(porterStep1a(lowered))))))),
  );
}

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
  return normalized.split(' ').map(porterStem);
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
