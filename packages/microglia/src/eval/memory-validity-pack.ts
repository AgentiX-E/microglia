/**
 * Read-side validity spans for a rendered memory pack, shared by the R405 write-render gate and
 * the R410 replay arm.
 *
 * A rendered pack carries a timestamp per note (LongMemEval-S bullet lines, LoCoMo dialogue
 * markers). For each note whose content overlaps the question, the span opens at the note's own
 * timestamp and closes at the next distinct timestamp of the same candidate key, or stays open on
 * the newest note. `validityFieldAnnotatedPack` appends ` [valid_from=...,valid_to=...]` at the end
 * of the note and leaves every other byte untouched; `stripValidityAnnotations` restores the input.
 */
import { contentWords, lineTimestamp } from '../memory/index.js';
import { stemToken } from '../protocol/index.js';
import {
  formatValidityField,
  validityFieldsFor,
  type ValidityField,
} from '../memory/validity-interval.js';
import { validityNotes, validityQuestionTerms, type ValidityIntervalLane } from './memory-validity-interval-gate.js';

export type ValidityFieldConfig = {
  readonly minOverlap: number;
  readonly maxMeanExtraCharsPerRow: number;
  readonly maxExtraCnyUpperBound: number;
};

export const VALIDITY_FIELD_CONFIG: ValidityFieldConfig = {
  minOverlap: 2,
  maxMeanExtraCharsPerRow: 600,
  maxExtraCnyUpperBound: 3,
};


function digitEnd(text: string, from: number): number {
  let index = from;
  while (text.charCodeAt(index) >= 48 && text.charCodeAt(index) <= 57) index += 1;
  return index;
}

type LocomoMarkerSpan = { readonly start: number; readonly end: number };

/** `[D<session>:<turn> @ <timestamp>]` spans, scanned linearly to avoid nested-quantifier backtracking. */
function locomoMarkerSpans(text: string): readonly LocomoMarkerSpan[] {
  const spans: LocomoMarkerSpan[] = [];
  let cursor = 0;
  while (cursor < text.length) {
    const open = text.indexOf('[D', cursor);
    if (open < 0) break;
    const colon = digitEnd(text, open + 2);
    if (colon === open + 2 || text.charCodeAt(colon) !== 58) {
      cursor = open + 1;
      continue;
    }
    const turnEnd = digitEnd(text, colon + 1);
    if (turnEnd === colon + 1 || !text.startsWith(' @ ', turnEnd)) {
      cursor = open + 1;
      continue;
    }
    const contentStart = turnEnd + 3;
    const close = text.indexOf(']', contentStart);
    if (close < 0) break;
    if (close === contentStart) {
      cursor = open + 1;
      continue;
    }
    spans.push({ start: open, end: close + 1 });
    cursor = close + 1;
  }
  return spans;
}
const ANNOTATION = /\s\[valid_from=\d{4}-\d{2}-\d{2}T\d{2}:\d{2}Z,valid_to=(?:\d{4}-\d{2}-\d{2}T\d{2}:\d{2}Z|open)\]/g;

function noteStems(text: string): ReadonlySet<string> {
  return new Set(contentWords(text).map((word) => stemToken(word)));
}

function overlapCount(terms: ReadonlySet<string>, stems: ReadonlySet<string>): number {
  let overlap = 0;
  for (const term of terms) if (stems.has(term)) overlap += 1;
  return overlap;
}

/** Remove the annotation suffixes this gate inserts, restoring the rendered pack byte for byte. */
export function stripValidityAnnotations(annotated: string): string {
  return annotated.replace(ANNOTATION, '');
}

export type AnnotatedPack = {
  readonly annotated: string;
  readonly matchingNotes: number;
  readonly closedIntervals: number;
  readonly openIntervals: number;
};

function fieldCounts(fields: readonly ValidityField[]): Pick<AnnotatedPack, 'closedIntervals' | 'openIntervals'> {
  return {
    closedIntervals: fields.filter((field) => field.validTo !== null).length,
    openIntervals: fields.filter((field) => field.validTo === null).length,
  };
}

/**
 * Annotate the question-matching dated notes of one rendered pack with their validity spans.
 *
 * LongMemEval-S notes are lines starting `- [`; LoCoMo notes are the slices opened by its
 * `[D#:# @ ...]` markers. Notes whose timestamp cannot be parsed are left untouched. Everything not
 * matching the question keeps its bytes and order, and `stripValidityAnnotations(annotated)` equals
 * the input rendered pack for every input.
 */
export function validityFieldAnnotatedPack(
  rendered: string,
  lane: ValidityIntervalLane,
  question: string,
  speakers: readonly string[],
  config: ValidityFieldConfig = VALIDITY_FIELD_CONFIG,
): AnnotatedPack {
  if (!Number.isInteger(config.minOverlap) || config.minOverlap < 1) {
    throw new RangeError('minOverlap must be a positive integer');
  }
  const notes = validityNotes(rendered, lane);
  const terms = validityQuestionTerms(question, speakers);
  const minOverlap = terms.size >= config.minOverlap ? config.minOverlap : Math.max(1, terms.size);
  const matches =
    terms.size === 0
      ? []
      : notes.filter((note) => overlapCount(terms, noteStems(note.text)) >= minOverlap);
  const fields = validityFieldsFor(matches.map((note) => ({ key: 'question', timestamp: note.timestamp, text: note.text })));
  const suffixByNote = new Map<string, string>();
  for (const [index, note] of matches.entries()) {
    const field = fields[index]!;
    suffixByNote.set(
      `${String(note.timestamp)}\u0000${note.text}`,
      ` [${formatValidityField({ validFrom: field.validFrom, validTo: field.validTo })}]`,
    );
  }
  const suffixOf = (timestamp: number, text: string): string | undefined =>
    suffixByNote.get(`${String(timestamp)}\u0000${text}`);
  let annotated = '';
  if (lane === 'longmemeval-s') {
    annotated = rendered
      .split('\n')
      .map((line) => {
        if (!line.startsWith('- [')) return line;
        const timestamp = lineTimestamp(line);
        if (timestamp === null) return line;
        const suffix = suffixOf(timestamp, line);
        return suffix === undefined ? line : `${line}${suffix}`;
      })
      .join('\n');
  } else {
    const markers = locomoMarkerSpans(rendered);
    let cursor = 0;
    for (const [index, marker] of markers.entries()) {
      const start = marker.end;
      const next = markers[index + 1];
      const end = next === undefined ? rendered.length : next.start;
      annotated += rendered.slice(cursor, end);
      cursor = end;
      const timestamp = lineTimestamp(`- ${rendered.slice(marker.start, marker.end)}`);
      if (timestamp === null) continue;
      const noteText = rendered.slice(start, end);
      const suffix = suffixOf(timestamp, noteText);
      if (suffix !== undefined) annotated += suffix;
    }
    annotated += rendered.slice(cursor);
  }
  return {
    annotated,
    matchingNotes: matches.length,
    ...fieldCounts(fields),
  };
}
