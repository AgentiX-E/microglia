import { describe, expect, it } from 'vitest';
import type { FeedbackEvent, RunRecord } from '@agentix-e/microglia';
import {
  HOST_RULE_FILTER,
  HOST_RULE_STATEMENT,
  hostRuleInterpreter,
  paidFilterOf,
} from '../nl2charts-host-pack.js';

function editEvent(after: unknown): FeedbackEvent {
  return {
    id: 'fb-1',
    namespace: 'host-lane',
    runId: 'run-1',
    at: 1_700_000_000_000,
    trust: 0.7,
    signal: { type: 'edit', after },
  } as unknown as FeedbackEvent;
}

function runOf(input: Record<string, unknown>, output: unknown): RunRecord {
  return { input, output } as unknown as RunRecord;
}

const BEFORE = { sql: 'SELECT amount FROM orders' };
const AFTER = { sql: "SELECT amount FROM orders WHERE status = 'paid'" };

describe('the paid filter probe', () => {
  it('recognises the house filter regardless of spacing and case', () => {
    expect(paidFilterOf("WHERE status = 'paid'")).toBe(true);
    expect(paidFilterOf("WHERE status='paid'")).toBe(true);
    expect(paidFilterOf("WHERE STATUS = 'PAID'")).toBe(true);
    expect(paidFilterOf('WHERE region = \'north\'')).toBe(false);
  });
});

describe('the host rule interpreter', () => {
  it('turns an edit that adds the paid filter into a scoped constraint', () => {
    const candidates = hostRuleInterpreter({
      event: editEvent(AFTER),
      run: runOf({ domain: 'sales', intent: 'revenue' }, BEFORE),
    });
    expect(candidates).toHaveLength(1);
    const candidate = candidates[0];
    expect(candidate?.kind).toBe('constraint');
    expect(candidate?.scope).toEqual({ task: 'query', domain: 'sales', intent: 'revenue' });
    expect(candidate?.statement).toBe(HOST_RULE_STATEMENT);
    expect(candidate?.payload).toEqual({
      when: { domain: 'sales', intent: 'revenue' },
      then: { filter: HOST_RULE_FILTER },
    });
    expect(candidate?.dedupeKey).toMatch(/^[0-9a-f]{16}$/);
  });

  it('ignores every event that is not an edit', () => {
    const event = {
      id: 'fb-1',
      namespace: 'host-lane',
      runId: 'run-1',
      at: 1,
      trust: 0.7,
      signal: { type: 'rating', value: 'down', reasons: ['values'] },
    } as unknown as FeedbackEvent;
    expect(hostRuleInterpreter({ event, run: runOf({ domain: 'sales', intent: 'revenue' }, BEFORE) })).toEqual([]);
  });

  it('ignores an edit with no recorded run output', () => {
    expect(hostRuleInterpreter({ event: editEvent(AFTER), run: undefined })).toEqual([]);
    expect(hostRuleInterpreter({ event: editEvent(AFTER), run: runOf({ domain: 'sales', intent: 'revenue' }, undefined) })).toEqual([]);
  });

  it('ignores non-statement payloads on either side of the edit', () => {
    const input = { domain: 'sales', intent: 'revenue' };
    for (const [before, after] of [
      [null, AFTER],
      [{ sql: 7 }, AFTER],
      [BEFORE, null],
      [BEFORE, { sql: 7 }],
    ] as const) {
      expect(hostRuleInterpreter({ event: editEvent(after), run: runOf(input, before) })).toEqual([]);
    }
  });

  it('teaches nothing when the filter is already present or is being removed', () => {
    const input = { domain: 'sales', intent: 'revenue' };
    expect(hostRuleInterpreter({ event: editEvent(AFTER), run: runOf(input, AFTER) })).toEqual([]);
    expect(hostRuleInterpreter({ event: editEvent(BEFORE), run: runOf(input, AFTER) })).toEqual([]);
  });

  it('needs string domain and intent features on the run', () => {
    expect(hostRuleInterpreter({ event: editEvent(AFTER), run: runOf({ domain: 'sales' }, BEFORE) })).toEqual([]);
    expect(hostRuleInterpreter({ event: editEvent(AFTER), run: runOf({ domain: 'sales', intent: 7 }, BEFORE) })).toEqual([]);
  });

  it('only teaches the revenue intent', () => {
    expect(
      hostRuleInterpreter({
        event: editEvent(AFTER),
        run: runOf({ domain: 'sales', intent: 'comparison' }, BEFORE),
      }),
    ).toEqual([]);
  });
});
