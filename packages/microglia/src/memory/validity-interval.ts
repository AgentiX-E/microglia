/**
 * Write-side temporal validity intervals for keyed dated notes.
 *
 * ## Why a field instead of deletion
 *
 * A fact updated over time has two readings: the question about "now" wants the latest value and
 * the question about "before" wants the earlier one. A write policy that overwrites the old note
 * removes the second reading; a read policy that keeps both notes can be wrong on whichever pole
 * its ranking favours. The write-side half of the fix is a field on every note: the span of time
 * during which the note's value was current for its key. A later note for the same key closes the
 * earlier note's span at its own timestamp instead of deleting the earlier note, and the newest
 * note for a key keeps an open span (`validTo: null`).
 *
 * ## What this module computes and what it refuses
 *
 * `validityFieldsFor` takes keyed dated entries and returns each entry with `validFrom` equal to
 * its own timestamp and `validTo` equal to the next distinct timestamp for the same key, or null
 * when no later note exists. Notes sharing a timestamp for one key share the same span, so an
 * interval is never empty or inverted; entries keep their input order and are never dropped.
 * `formatValidityField` renders one field as `valid_from=...,valid_to=...` in UTC minutes for a
 * read-side annotation. Invalid keys or non-finite timestamps raise `RangeError`; the module never
 * invents a timestamp, never mutates its input and never calls a model or store.
 */

/** One keyed dated note before its validity field is attached. */
export type ValidityEntry = {
  readonly key: string;
  readonly timestamp: number;
  readonly text: string;
};

/** The validity span of one note: the moment it became current and the moment it stops being current. */
export type ValidityField = {
  readonly validFrom: number;
  readonly validTo: number | null;
};

/** One note with its computed validity field attached. */
export type ValidityAnnotatedEntry = ValidityEntry & ValidityField;

function pad2(value: number): string {
  return value < 10 ? `0${String(value)}` : String(value);
}

/** UTC minute timestamp (`YYYY-MM-DDTHH:MMZ`), the resolution both lane renderers carry. */
export function isoUtcMinute(milliseconds: number): string {
  const date = new Date(milliseconds);
  return `${String(date.getUTCFullYear())}-${pad2(date.getUTCMonth() + 1)}-${pad2(date.getUTCDate())}T${pad2(date.getUTCHours())}:${pad2(date.getUTCMinutes())}Z`;
}

/**
 * Attach a validity field to every keyed dated note.
 *
 * For one key the distinct timestamps are ordered; a note at timestamp `t` is current from `t` to
 * the next distinct timestamp for that key, and the newest timestamp stays open. Every input entry
 * yields exactly one output entry in input order, so a caller that renders annotated notes keeps
 * the full pack and closes spans rather than deleting older ones.
 */
export function validityFieldsFor(entries: readonly ValidityEntry[]): readonly ValidityAnnotatedEntry[] {
  const timestampsByKey = new Map<string, Set<number>>();
  for (const entry of entries) {
    if (typeof entry.key !== 'string' || entry.key.length === 0) {
      throw new RangeError('validity entry key must be a non-empty string');
    }
    if (!Number.isFinite(entry.timestamp)) {
      throw new RangeError(`validity entry ${entry.key} has no finite timestamp`);
    }
    const seen = timestampsByKey.get(entry.key);
    if (seen === undefined) {
      timestampsByKey.set(entry.key, new Set([entry.timestamp]));
    } else {
      seen.add(entry.timestamp);
    }
  }
  const closeAtByKey = new Map<string, Map<number, number | null>>();
  for (const [key, seen] of timestampsByKey) {
    const ordered = [...seen].sort((left, right) => left - right);
    const closes = new Map<number, number | null>();
    for (const [index, timestamp] of ordered.entries()) {
      closes.set(timestamp, index + 1 < ordered.length ? ordered[index + 1]! : null);
    }
    closeAtByKey.set(key, closes);
  }
  return entries.map((entry) => ({
    key: entry.key,
    timestamp: entry.timestamp,
    text: entry.text,
    validFrom: entry.timestamp,
    validTo: closeAtByKey.get(entry.key)!.get(entry.timestamp)!,
  }));
}

/** Render one validity field as a compact read-side annotation. */
export function formatValidityField(field: ValidityField): string {
  const to = field.validTo === null ? 'open' : isoUtcMinute(field.validTo);
  return `valid_from=${isoUtcMinute(field.validFrom)},valid_to=${to}`;
}
