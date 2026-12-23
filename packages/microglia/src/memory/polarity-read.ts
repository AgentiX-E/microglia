/**
 * Read-side temporal polarity for memory packs.
 *
 * ## Why a read policy, when the write side is already normalised
 *
 * The transcript arms already resolve relative time words at ingestion (`normalizeRelativeTime`), so
 * a note keeps its calendar meaning. What ingestion cannot decide is which pole of a fact a future
 * question asks about: "what was my personal best in May" and "what is my personal best now" name the
 * same key at two different times. A store that returns its top lexical hits in relevance order
 * hands the model both values side by side with no frame for reading them, which is the
 * read-side half of the memory negative effect R393 measured (`conflictKeyReversal` and
 * `verbatimReplay` each lost one pole of every twin).
 *
 * The policy here is deterministic and model-free: it reads the question's temporal frame
 * (`past` or `current`), parses the timestamp every rendered note carries, and puts the most
 * lexically overlapping notes of the named pole at the head of the pack under an explicit frame
 * line. Ingestion, the retrieved chunk set and the character budget are untouched, so the pack ids
 * and the evidence recall stay an exact statement about the same store rows; only the reading order
 * and the frame the answer sees change.
 *
 * ## What the policy does not claim
 *
 * It does not rewrite a fact, drop an older value or decide an answer. A note that does not share a
 * content word with the question is left in relevance order, a pack with no timestamp is returned
 * byte for byte, and a past question with no matching note keeps its pack without a frame. The
 * paid readback measures whether the frame helps; the offline gates measure the order it produces.
 */

/** Which temporal pole a question names. */
export type QuestionPolarity = 'past' | 'current';

/**
 * Past-frame markers, the same lexicon the R393 polarity gate measured on LongMemEval-S.
 *
 * The list is deliberately closed: "what is my current X" has no marker and reads as `current`,
 * which is the common case, while a question that asks about an earlier state has to say so.
 */
export const QUESTION_PAST_MARKERS =
  /\b(initial(?:ly)?|previous(?:ly)?|before|used to|when i (?:just )?started|earlier|originally)\b/i;

/** How many pole-matching notes are moved to the head of the pack. */
export const POLARITY_HEAD_LINES = 3;

const POLARITY_FRAMES: Readonly<Record<QuestionPolarity, string>> = {
  past: 'Time frame: the question asks about an earlier state. Notes below come from a long conversation; when notes state an earlier and a later value for the same fact, prefer the earlier one.',
  current:
    'Time frame: the question asks about the current state. Notes below come from a long conversation; when notes state an earlier and a later value for the same fact, prefer the later one.',
};

const POLARITY_TAIL_FRAMES: Readonly<Record<QuestionPolarity, string>> = {
  past: 'Time frame: the question asks about an earlier state. Notes above come from a long conversation; when notes state an earlier and a later value for the same fact, prefer the earlier one.',
  current:
    'Time frame: the question asks about the current state. Notes above come from a long conversation; when notes state an earlier and a later value for the same fact, prefer the later one.',
};

const STOPWORDS = new Set([
  'a', 'an', 'and', 'are', 'as', 'at', 'be', 'been', 'but', 'by', 'can', 'could', 'did', 'do',
  'does', 'for', 'from', 'had', 'has', 'have', 'how', 'i', 'in', 'is', 'it', 'me', 'my', 'of',
  'on', 'or', 'our', 'she', 'so', 'that', 'the', 'their', 'them', 'they', 'this', 'to', 'us',
  'was', 'we', 'were', 'what', 'when', 'where', 'which', 'who', 'why', 'will', 'with', 'would',
  'you', 'your',
]);

const MONTHS: ReadonlyMap<string, number> = new Map([
  ['january', 0], ['february', 1], ['march', 2], ['april', 3], ['may', 4], ['june', 5],
  ['july', 6], ['august', 7], ['september', 8], ['october', 9], ['november', 10], ['december', 11],
  ['jan', 0], ['feb', 1], ['mar', 2], ['apr', 3], ['jun', 5], ['jul', 6], ['aug', 7],
  ['sep', 8], ['sept', 8], ['oct', 9], ['nov', 10], ['dec', 11],
]);

/** LongMemEval-S note line: `- [2023/05/28 (Sun) 18:12] (session) role: text`. */
const LME_STAMP = /^- \[(\d{4})\/(\d{2})\/(\d{2})\b[^\]]*?\b(\d{1,2}):(\d{2})\]/;

/** LoCoMo note line: `- [D1:3 @ 1:56 pm on 8 May, 2023] speaker: text`. */
const LOCOMO_STAMP = /^- \[[^\]]*?@\s*(\d{1,2}):(\d{2})\s*(am|pm)\s+on\s+(\d{1,2})\s+([A-Za-z]+),?\s+(\d{4})\]/;

/** The pole a question asks about: `past` when a temporal marker is present, otherwise `current`. */
export function questionPolarity(question: string): QuestionPolarity {
  return QUESTION_PAST_MARKERS.test(question) ? 'past' : 'current';
}

/** The frame line rendered above the notes for one pole. */
export function polarityFrame(polarity: QuestionPolarity): string {
  return POLARITY_FRAMES[polarity];
}

/**
 * The frame line rendered below the notes for one pole.
 *
 * A placement that leaves the notes in their retrieved order can still state the pole; the sentence
 * is the head frame with its positional word turned around, so a pack keeps its original bytes above
 * the frame and a shared pack stays a shared prompt prefix for a provider's automatic caching.
 */
export function polarityTailFrame(polarity: QuestionPolarity): string {
  return POLARITY_TAIL_FRAMES[polarity];
}

/** One line of a rendered pack, with the fields the reading order is computed from. */
export type PolarityPackLine = {
  /** Position in the rendered pack, from zero. */
  readonly order: number;
  /** Milliseconds the note carries, or null when its line has no parseable timestamp. */
  readonly timestamp: number | null;
  /** Content words shared with the question. */
  readonly overlap: number;
  /** The line exactly as rendered. */
  readonly text: string;
};

/** Content words of a text: lowercase alphanumeric tokens longer than one character, absent stopwords. */
export function contentWords(text: string): readonly string[] {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .split(' ')
    .filter((token) => token.length > 1 && !STOPWORDS.has(token));
}

/**
 * The point in time a rendered note carries.
 *
 * Both lane formats open the line with a bracketed timestamp; anything else returns null and is
 * never moved to the head of the pack, so a note without a date cannot displace a dated one.
 */
export function lineTimestamp(text: string): number | null {
  const lme = LME_STAMP.exec(text);
  if (lme !== null) {
    return Date.UTC(
      Number(lme[1]),
      Number(lme[2]) - 1,
      Number(lme[3]),
      Number(lme[4]),
      Number(lme[5]),
    );
  }
  const locomo = LOCOMO_STAMP.exec(text);
  if (locomo !== null) {
    const month = MONTHS.get(locomo[5]!.toLowerCase());
    if (month === undefined) return null;
    const hour = (Number(locomo[1]) % 12) + (locomo[3]!.toLowerCase() === 'pm' ? 12 : 0);
    return Date.UTC(Number(locomo[6]), month, Number(locomo[4]), hour, Number(locomo[2]));
  }
  return null;
}

/** Split a rendered pack into the lines the reading order is computed over. */
export function parsePolarityPackLines(rendered: string, question: string): readonly PolarityPackLine[] {
  const asked = new Set(contentWords(question));
  const lines: PolarityPackLine[] = [];
  for (const text of rendered.split('\n')) {
    if (text.trim().length === 0) continue;
    const overlap = contentWords(text).filter((token) => asked.has(token)).length;
    lines.push({ order: lines.length, timestamp: lineTimestamp(text), overlap, text });
  }
  return lines;
}

/**
 * Read a pack at the pole the question names.
 *
 * The pole-matching notes — those that share at least one content word with the question — are
 * ordered newest-first for a current question and oldest-first for a past one, and at most
 * `POLARITY_HEAD_LINES` of them are moved to the head under the frame line. Everything else keeps
 * the relevance order the retriever produced. A pack whose lines carry no timestamp, or whose notes
 * share no content word with the question, is returned unchanged: there is nothing the frame would
 * place, and adding it anyway would be a change the mechanism cannot support.
 */
export function polarityReadPack(rendered: string, question: string): string {
  const parsed = parsePolarityPackLines(rendered, question);
  if (parsed.every((line) => line.timestamp === null)) return rendered;
  const polarity = questionPolarity(question);
  const candidates = parsed
    .filter((line) => line.timestamp !== null && line.overlap > 0)
    .sort((left, right) => {
      const delta =
        polarity === 'current'
          ? right.timestamp! - left.timestamp!
          : left.timestamp! - right.timestamp!;
      return delta !== 0 ? delta : left.order - right.order;
    });
  const head = candidates.slice(0, POLARITY_HEAD_LINES);
  if (head.length === 0) return rendered;
  const moved = new Set(head.map((line) => line.order));
  const ordered = [...head, ...parsed.filter((line) => !moved.has(line.order))];
  return [polarityFrame(polarity), ...ordered.map((line) => line.text)].join('\n');
}


/**
 * Append the frame line below a pack without touching the notes.
 *
 * The same guard as `polarityReadPack` decides whether a frame applies at all: the pack must carry dated
 * notes and at least one of them must share a content word with the question. When it does, the pack is
 * returned byte for byte with the tail frame appended on its own line; the rendered notes above are
 * untouched, so the prompt prefix a provider caches for a repeated pack survives the policy.
 */
export function polarityAppendPack(rendered: string, question: string): string {
  const parsed = parsePolarityPackLines(rendered, question);
  if (parsed.every((line) => line.timestamp === null)) return rendered;
  if (!parsed.some((line) => line.timestamp !== null && line.overlap > 0)) return rendered;
  return `${rendered}\n${polarityTailFrame(questionPolarity(question))}`;
}
