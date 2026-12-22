/**
 * Resolving a turn's relative time words against that turn's own timestamp, at extraction time.
 *
 * ## Why this is a memory primitive rather than a prompt instruction
 *
 * R378 and R379 measured a notes-only memory lane on LoCoMo and LongMemEval-S. The notes carried the
 * turn that answers "When did Caroline go to the LGBTQ support group?" verbatim — "I went to a LGBTQ
 * support group yesterday" — under a statement prefix that already spelled the turn's date ("1:56 pm
 * on 8 May, 2023"). Asked when the visit happened, the model answered "yesterday": the date was in
 * the memory, but the answer was written in the conversation's own relative frame and no later step
 * resolved it. A memory written today and read tomorrow cannot keep "yesterday" meaning the day it
 * was spoken, so the resolution belongs where the timestamp is still known — at ingestion.
 *
 * Hosts that store transcript turns, logs or notes with a `when` can call this function to rewrite
 * such words to absolute dates before the statement enters memory. It is value-free and domain-blind:
 * it knows English calendar words and arithmetic on a calendar date, nothing about any task.
 *
 * ## What is resolved, and what is deliberately left alone
 *
 * Resolved, each against the supplied timestamp:
 *
 *   yesterday / today / tomorrow / the day before yesterday / the day after tomorrow
 *   tonight / last night                     -> "the night of <date>"
 *   last <weekday> / next <weekday>          -> the nearest matching weekday strictly before/after
 *   N days ago (digits, one..twelve, a/an)   -> "<N> days" before
 *   last|this|next week                      -> the Monday-to-Sunday week range
 *   last|this|next month                     -> "in <Month YYYY>"
 *   last|this|next year                      -> "in <YYYY>"
 *
 * Left alone, because resolving them would mean inventing precision the timestamp does not carry:
 * "last weekend" (two days, and "last" depends on which day the sentence is spoken), "last week" as
 * a range of days rather than the calendar week, "a few days ago", "recently", "lately", and partly
 * numeric spans such as "N weeks ago" or "N years ago". Those stay verbatim; the treatment is a
 * rewrite of unambiguous calendar-day and calendar-unit references, not a paraphrase.
 *
 * ## Dates are UTC calendar arithmetic
 *
 * Timestamps name a wall-clock day, not an instant. Every operation is therefore on a calendar date
 * (year, month, day) with UTC arithmetic: no timezone offset is applied and no DST can move a day.
 * Only timestamps in the three shapes the memory lanes carry are accepted — LongMemEval's
 * `YYYY/MM/DD (Ddd) HH:MM`, LoCoMo's `h:mm am/pm on D Month, YYYY`, and a bare ISO or `D Month YYYY`
 * date — and anything else is refused rather than guessed, because a wrong absolute date in memory
 * is worse than an unnormalised relative one.
 */
const MONTH_NAMES: readonly string[] = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

const WEEKDAY_NAMES: readonly string[] = [
  'sunday',
  'monday',
  'tuesday',
  'wednesday',
  'thursday',
  'friday',
  'saturday',
];

const NUMBER_WORDS: Readonly<Record<string, number>> = {
  a: 1,
  an: 1,
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
  eleven: 11,
  twelve: 12,
};

/** Words that already supply the preposition a date would otherwise need ("since yesterday"). */
const PREPOSITIONS = new Set([
  'on',
  'at',
  'since',
  'until',
  'till',
  'before',
  'after',
  'from',
  'by',
  'for',
  'of',
  'in',
  'during',
  'over',
]);

/** A calendar day with a one-based month, independent of timezone. */
export type CalendarDate = {
  readonly year: number;
  readonly month: number;
  readonly day: number;
};

function dayOf(year: number, month: number, day: number, at: string): CalendarDate {
  if (month < 1 || month > 12 || day < 1 || day > 31) {
    throw new RangeError(`invalid calendar date in timestamp: ${at}`);
  }
  const probe = new Date(Date.UTC(year, month - 1, day));
  if (probe.getUTCMonth() !== month - 1 || probe.getUTCDate() !== day) {
    throw new RangeError(`invalid calendar date in timestamp: ${at}`);
  }
  return { year, month, day };
}

function monthOf(name: string, at: string): number {
  const index = MONTH_NAMES.findIndex((month) => month.toLowerCase() === name.toLowerCase());
  if (index < 0) throw new RangeError(`unknown month '${name}' in timestamp: ${at}`);
  return index + 1;
}

/**
 * Parse the timestamp a memory statement carries into a calendar day.
 *
 * Throws `RangeError` for any shape other than the accepted ones and for a day that does not exist
 * (31 February, 29 February in a non-leap year). Guessing a date from an unrecognised string would
 * put a confident wrong absolute date into memory.
 */
export function parseLaneTimestamp(at: string): CalendarDate {
  const trimmed = at.trim();
  const numeric = /^(\d{4})[/-](\d{1,2})[/-](\d{1,2})(?: \([A-Za-z]+\))?(?: \d{1,2}:\d{2})?$/.exec(trimmed);
  if (numeric !== null) {
    return dayOf(Number(numeric[1]), Number(numeric[2]), Number(numeric[3]), at);
  }
  const spoken = /^\d{1,2}:\d{2}\s*(?:am|pm)\s+on\s+(\d{1,2})\s+([A-Za-z]+),?\s+(\d{4})$/i.exec(trimmed);
  if (spoken !== null) {
    return dayOf(Number(spoken[3]), monthOf(spoken[2]!, at), Number(spoken[1]), at);
  }
  const bare = /^(\d{1,2})\s+([A-Za-z]+),?\s+(\d{4})$/.exec(trimmed);
  if (bare !== null) {
    return dayOf(Number(bare[3]), monthOf(bare[2]!, at), Number(bare[1]), at);
  }
  throw new RangeError(`unsupported timestamp: ${at}`);
}

function utcDate(date: CalendarDate): Date {
  return new Date(Date.UTC(date.year, date.month - 1, date.day));
}

function fromUtc(moment: Date): CalendarDate {
  return { year: moment.getUTCFullYear(), month: moment.getUTCMonth() + 1, day: moment.getUTCDate() };
}

/** Calendar-day offset; UTC milliseconds keep leap years and month lengths exact. */
export function addDays(date: CalendarDate, days: number): CalendarDate {
  return fromUtc(new Date(utcDate(date).getTime() + days * 86_400_000));
}

function weekdayOf(date: CalendarDate): number {
  return utcDate(date).getUTCDay();
}

/** Monday of the Monday-to-Sunday week containing the date. */
function mondayOf(date: CalendarDate): CalendarDate {
  const weekday = weekdayOf(date);
  return addDays(date, weekday === 0 ? -6 : 1 - weekday);
}

/** The day as "7 May 2023", the form LoCoMo's gold answers are written in. */
export function formatCalendarDate(date: CalendarDate): string {
  return `${String(date.day)} ${MONTH_NAMES[date.month - 1]!} ${String(date.year)}`;
}

function shiftMonth(date: CalendarDate, delta: number): { readonly year: number; readonly month: number } {
  const zeroBased = date.year * 12 + (date.month - 1) + delta;
  return { year: Math.floor(zeroBased / 12), month: (zeroBased % 12) + 1 };
}

function capitalize(text: string): string {
  return text[0]!.toUpperCase() + text.slice(1);
}

function previousWord(before: string): string {
  return (/([A-Za-z]+)$/.exec(before.replace(/\s+$/, '')) ?? ['', ''])[1]!.toLowerCase();
}

function startsSentence(before: string): boolean {
  const trimmed = before.replace(/\s+$/, '');
  if (trimmed === '') return true;
  return /[.!?]/.test(trimmed[trimmed.length - 1]!);
}

/**
 * Render a date phrase where a match sits: "on <date>" unless the sentence already supplied a
 * preposition, and capitalised when the match opens a sentence.
 */
function datePhrase(before: string, dateText: string, prefix = 'on '): string {
  const rendered = PREPOSITIONS.has(previousWord(before)) ? dateText : `${prefix}${dateText}`;
  return startsSentence(before) ? capitalize(rendered) : rendered;
}

function replacePattern(
  text: string,
  pattern: RegExp,
  render: (match: RegExpExecArray, before: string) => string,
): string {
  return text.replace(pattern, (...args: unknown[]) => {
    const match = args[0] as string;
    const offset = args[args.length - 2] as number;
    const source = args[args.length - 1] as string;
    const groups = args.slice(1, -2) as string[];
    const result = Object.assign([match, ...groups], { index: offset }) as unknown as RegExpExecArray;
    return render(result, source.slice(0, offset));
  });
}

/**
 * Rewrite the relative time words of one statement against the timestamp of the turn it came from.
 *
 * Idempotent: the output contains absolute dates, which no pattern here rewrites, so running it a
 * second time returns the input unchanged. Throws `RangeError` when the timestamp itself cannot be
 * read.
 */
export function normalizeRelativeTime(text: string, at: string): string {
  const date = parseLaneTimestamp(at);
  let out = text;

  out = replacePattern(out, /\bthe day before yesterday\b(?!['’]s)/gi, (_match, before) =>
    datePhrase(before, formatCalendarDate(addDays(date, -2))),
  );
  out = replacePattern(out, /\bthe day after tomorrow\b(?!['’]s)/gi, (_match, before) =>
    datePhrase(before, formatCalendarDate(addDays(date, 2))),
  );
  out = replacePattern(out, /\blast night\b(?!['’]s)/gi, (_match, before) => {
    const rendered = `the night of ${formatCalendarDate(addDays(date, -1))}`;
    return startsSentence(before) ? capitalize(rendered) : rendered;
  });
  out = replacePattern(out, /\btonight\b(?!['’]s)/gi, (_match, before) => {
    const rendered = `the night of ${formatCalendarDate(date)}`;
    return startsSentence(before) ? capitalize(rendered) : rendered;
  });

  out = replacePattern(
    out,
    /\b(last|next)\s+(sunday|monday|tuesday|wednesday|thursday|friday|saturday)\b(?!['’]s)/gi,
    (match, before) => {
      const direction = match[1]!.toLowerCase();
      const target = WEEKDAY_NAMES.indexOf(match[2]!.toLowerCase());
      const current = weekdayOf(date);
      const backwards = (current - target + 7) % 7 || 7;
      const forwards = (target - current + 7) % 7 || 7;
      const resolved = addDays(date, direction === 'last' ? -backwards : forwards);
      return datePhrase(before, formatCalendarDate(resolved));
    },
  );

  out = replacePattern(
    out,
    /\b(\d+|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|a|an)\s+days?\s+ago\b/gi,
    (match, before) => {
      const raw = match[1]!.toLowerCase();
      const count = /^\d+$/.test(raw) ? Number(raw) : NUMBER_WORDS[raw]!;
      return datePhrase(before, formatCalendarDate(addDays(date, -count)));
    },
  );

  out = replacePattern(
    out,
    /\b(last|this|next)\s+week\b(?!['’]s)/gi,
    (match, before) => {
      const shift = match[1]!.toLowerCase() === 'last' ? -1 : match[1]!.toLowerCase() === 'next' ? 1 : 0;
      const monday = mondayOf(addDays(date, shift * 7));
      const sunday = addDays(monday, 6);
      return datePhrase(
        before,
        `the week of ${formatCalendarDate(monday)} to ${formatCalendarDate(sunday)}`,
        'in ',
      );
    },
  );

  out = replacePattern(
    out,
    /\b(last|this|next)\s+month\b(?!['’]s)/gi,
    (match, before) => {
      const shift = match[1]!.toLowerCase() === 'last' ? -1 : match[1]!.toLowerCase() === 'next' ? 1 : 0;
      const shifted = shiftMonth(date, shift);
      return datePhrase(
        before,
        `${MONTH_NAMES[shifted.month - 1]!} ${String(shifted.year)}`,
        'in ',
      );
    },
  );

  out = replacePattern(out, /\b(last|this|next)\s+year\b(?!['’]s)/gi, (match, before) => {
    const shift = match[1]!.toLowerCase() === 'last' ? -1 : match[1]!.toLowerCase() === 'next' ? 1 : 0;
    return datePhrase(before, String(date.year + shift), 'in ');
  });

  out = replacePattern(out, /\b(yesterday|today|tomorrow)\b(?!['’]s)/gi, (match, before) => {
    const word = match[1]!.toLowerCase();
    const delta = word === 'yesterday' ? -1 : word === 'tomorrow' ? 1 : 0;
    return datePhrase(before, formatCalendarDate(addDays(date, delta)));
  });

  return out;
}
