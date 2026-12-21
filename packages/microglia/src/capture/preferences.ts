/**
 * Opt-in preference intake for the evaluator layer.
 *
 * A `preference` feedback signal was accepted, validated and then dropped: `creditOf` returns
 * `undefined` for it and nothing consumed it. When a host supplies `EvaluatorIntakeOptions`, the
 * same event additionally carries the normalised `PreferencePair` in its provenance metadata under
 * one key, so any `MemoryPort` and journal persists it without a schema change, knowledge is never
 * written, `creditOf` is untouched, and a mining pool can be read back by `programId`.
 */
import { MicrogliaError } from '../protocol/errors.js';
import {
  PREFERENCE_PAIR_SCHEMA,
  normalisePreferencePair,
  type PreferencePair,
} from '../protocol/preference.js';
import type { FeedbackEvent, FeedbackSignal, Json, RunRecord } from '../protocol/types.js';
import type { EvaluatorIntakeOptions } from './options.js';

export const EVALUATOR_INTAKE_KEY = 'evaluatorIntake' as const;

type PreferenceSignal = Extract<FeedbackSignal, { type: 'preference' }>;

function assertProgramId(programId: unknown): string {
  if (typeof programId !== 'string' || programId.trim().length === 0) {
    throw new MicrogliaError('MG_E_CONFIG', 'evaluatorIntake.programId must be a non-empty string');
  }
  return programId;
}

/** Build the pair a preference signal contributes to a program's mining pool. */
export function buildIntakePair(
  run: RunRecord,
  signal: PreferenceSignal,
  options: EvaluatorIntakeOptions,
): PreferencePair {
  assertProgramId(options.programId);
  const criterion = options.criterionOf === undefined ? signal.criterion : options.criterionOf(signal);
  return normalisePreferencePair({
    schema: PREFERENCE_PAIR_SCHEMA,
    task: run.task,
    a: signal.chosenRunId,
    b: signal.rejectedRunId,
    outcome: 'a',
    ...(criterion === undefined ? {} : { criterion }),
  });
}

/**
 * Attach the side-record to a preference event; any other signal is returned unchanged.
 * The event object is copied, never mutated.
 */
export function withEvaluatorIntake(
  event: FeedbackEvent,
  run: RunRecord,
  options: EvaluatorIntakeOptions,
): FeedbackEvent {
  assertProgramId(options.programId);
  if (event.signal.type !== 'preference') return event;
  const pair = buildIntakePair(run, event.signal, options);
  const metadata = {
    ...(event.provenance.metadata ?? {}),
    [EVALUATOR_INTAKE_KEY]: {
      programId: options.programId,
      pair: pair as unknown as Json,
    } as Json,
  };
  return { ...event, provenance: { ...event.provenance, metadata } };
}

/**
 * Read the pairs recorded for one program, de-duplicated by pair identity in event order.
 * Malformed side-records are skipped rather than failing the whole pool.
 */
export function preferencePairsOf(
  events: readonly FeedbackEvent[],
  programId: string,
): readonly PreferencePair[] {
  assertProgramId(programId);
  const seen = new Set<string>();
  const pairs: PreferencePair[] = [];
  for (const event of events) {
    const raw = event.provenance.metadata?.[EVALUATOR_INTAKE_KEY];
    if (raw === undefined || raw === null || typeof raw !== 'object' || Array.isArray(raw)) continue;
    const record = raw as Record<string, unknown>;
    if (record.programId !== programId) continue;
    try {
      const pair = normalisePreferencePair(record.pair);
      if (seen.has(pair.pairId)) continue;
      seen.add(pair.pairId);
      pairs.push(pair);
    } catch {
      continue;
    }
  }
  return pairs;
}
