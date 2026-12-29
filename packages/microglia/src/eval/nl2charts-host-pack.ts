/**
 * R474 — the host pack of the microglia-owned host lane: one structured edit, one scoped rule.
 *
 * The host owns its domain semantics; microglia only forwards feedback events. This file is that
 * host's interpreter for the lane in `bin/nl2charts-host-lane.ts`: when a user corrects an answer
 * by adding the house revenue filter, the edit becomes a scoped constraint that the distiller can
 * store and a later recall can inject. The rule text is the exact phrase the lane's seam check
 * asserts in the repair prompt, so a pack that renders without it is a failed assertion rather
 * than a pass by silence.
 */
import { dedupeKeyOf, type DistillCandidate, type FeedbackEvent, type Json, type RunRecord } from '@agentix-e/microglia';

/** The house convention a customer's revenue number follows. */
export const HOST_RULE_FILTER = "status = 'paid'";

/** The sentence a recalled pack must carry for the lane to count the rule as delivered. */
export const HOST_RULE_STATEMENT =
  "For revenue questions, count only paid orders: filter status = 'paid'.";

const PAID_FILTER = /status\s*=\s*'paid'/i;

/** True when a statement already carries the house revenue filter. */
export function paidFilterOf(statement: string): boolean {
  return PAID_FILTER.test(statement);
}

function statementOf(value: unknown): string | undefined {
  if (typeof value !== 'object' || value === null) return undefined;
  const statement = (value as { sql?: unknown }).sql;
  return typeof statement === 'string' ? statement : undefined;
}

/**
 * Turn a correction that adds the paid filter into a scoped constraint.
 *
 * An edit that removes the filter, changes something else, or carries no revenue features teaches
 * nothing: the interpreter emits a candidate only for the one diff the host actually owns.
 */
export function hostRuleInterpreter(context: {
  readonly event: FeedbackEvent;
  readonly run: RunRecord | undefined;
}): readonly DistillCandidate[] {
  const { event, run } = context;
  if (event.signal.type !== 'edit') return [];
  if (run === undefined || run.output === undefined) return [];
  const before = statementOf(run.output);
  const after = statementOf(event.signal.after);
  if (before === undefined || after === undefined) return [];
  if (paidFilterOf(before) || !paidFilterOf(after)) return [];
  const domain = run.input['domain'];
  const intent = run.input['intent'];
  if (typeof domain !== 'string' || typeof intent !== 'string') return [];
  if (intent !== 'revenue') return [];
  const scope = { task: 'query', domain, intent };
  return [
    {
      namespace: event.namespace,
      kind: 'constraint',
      scope,
      statement: HOST_RULE_STATEMENT,
      payload: { when: { domain, intent }, then: { filter: HOST_RULE_FILTER } } as unknown as Json,
      evidence: {
        feedbackId: event.id,
        runId: event.runId,
        at: event.at,
        weight: event.trust,
      },
      trust: event.trust,
      dedupeKey: dedupeKeyOf({
        namespace: event.namespace,
        kind: 'constraint',
        scope,
        statement: HOST_RULE_STATEMENT,
      }),
    },
  ];
}
