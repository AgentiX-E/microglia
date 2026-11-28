/**
 * Behaviour tests for R257 context-pollution gate — the read-time assembly gate that keeps accumulated
 * task/feedback logs from diluting the live task.
 *
 * Every numeric expectation is derived by hand from the registered ladder and the recorded MemoryBench finding
 * (ICML 2025, arXiv 2510.17281): on short-input/long-output (SiLo) tasks the memoryless backbone beats every
 * memory system because historical logs are injected as if they were live context. A wrong ladder, a wrong
 * 600-token threshold, or a wrong inequality fails here before the three-reader contract can hide it.
 */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import {
  contextPollution,
  LOG_SHARE_FLOOR_MILLI,
  TOKEN_THRESHOLD,
  ITEM_KINDS,
  type ContextPollutionInput,
} from '../context-pollution.js';

const ROOT = process.cwd() + '/';
const fixture = JSON.parse(
  readFileSync(`${ROOT}eval/fixtures/context-pollution.json`, 'utf8'),
) as { cases: readonly { id: string; input: ContextPollutionInput }[] };

const inputOf = (id: string): ContextPollutionInput => {
  const found = fixture.cases.find((c) => c.id === id);
  if (!found) throw new Error(`fixture case not found: ${id}`);
  return found.input;
};

describe('contextPollution — registered ladder', () => {
  it('admits a clean context of only current turns and lessons', () => {
    const r = contextPollution(inputOf('clean-context'));
    expect(r.verdict).toBe('admit');
    expect(r.reason).toBe('clean-context');
    expect(r.format).toBe('LiSo');
    expect(r.logShareMilli).toBe(0);
    expect(r.keptIds).toEqual(['cur', 'lesson']);
  });

  it('trims a light presence of task logs below the floor', () => {
    const r = contextPollution(inputOf('log-present'));
    expect(r.verdict).toBe('trim');
    expect(r.reason).toBe('log-present');
    expect(r.logShareMilli).toBe(100);
    expect(r.keptIds).toEqual(['cur']);
  });

  it('trims a feedback-log-dominant context on a non-SiLo task', () => {
    const r = contextPollution(inputOf('feedback-dominant'));
    expect(r.verdict).toBe('trim');
    expect(r.reason).toBe('feedback-dominant');
    expect(r.decidingSignal).toBe('feedback-mix');
    expect(r.keptIds).toEqual(['cur']);
  });

  it('goes memoryless on a SiLo task whose context is log-dominant', () => {
    const r = contextPollution(inputOf('si-lo-log-dominant'));
    expect(r.verdict).toBe('memoryless');
    expect(r.reason).toBe('siLo-log-dominant');
    expect(r.format).toBe('SiLo');
    expect(r.keptIds).toEqual([]);
  });

  it('trims an over-budget context even when the log share is light', () => {
    const r = contextPollution(inputOf('over-budget'));
    expect(r.verdict).toBe('trim');
    expect(r.reason).toBe('over-budget');
    expect(r.overBudgetByTokens).toBe(500);
    expect(r.keptIds).toEqual(['cur']);
  });

  it('goes memoryless on an empty retrieval set rather than reporting a free win', () => {
    const r = contextPollution(inputOf('no-items'));
    expect(r.verdict).toBe('memoryless');
    expect(r.reason).toBe('no-items');
    expect(r.totalTokens).toBe(0);
    expect(r.logShareMilli).toBe(0);
    expect(r.keptIds).toEqual([]);
  });
});

describe('contextPollution — falsifiable boundaries', () => {
  it('treats log share at the floor as dominant (>= not >)', () => {
    const r = contextPollution(inputOf('boundary-log-share'));
    expect(r.logShareMilli).toBe(500);
    expect(r.reason).toBe('feedback-dominant');
  });

  it('allows spending exactly the token budget (over-budget is strict >)', () => {
    const r = contextPollution(inputOf('boundary-budget'));
    expect(r.reason).toBe('log-present');
    expect(r.overBudgetByTokens).toBe(0);
  });

  it('classifies at the 600-token threshold: 599 input is short, 600 is long', () => {
    expect(contextPollution(inputOf('boundary-silo')).format).toBe('SiLo');
    expect(contextPollution(inputOf('boundary-lilo')).format).toBe('LiLo');
    expect(contextPollution(inputOf('boundary-silo')).reason).toBe('siLo-log-dominant');
    expect(contextPollution(inputOf('boundary-lilo')).reason).toBe('log-present');
  });

  it('classifies a short-input/short-output task as SiSo', () => {
    const r = contextPollution({
      id: 'cp-siso',
      inputTokens: 300,
      outputTokens: 200,
      budgetTokens: 2000,
      items: [{ id: 'cur', kind: 'current-context', tokens: 500 }],
    });
    expect(r.format).toBe('SiSo');
    expect(r.reason).toBe('clean-context');
  });

  it('lets the format rung outrank over-budget when both fire', () => {
    const r = contextPollution(inputOf('priority-format'));
    expect(r.verdict).toBe('memoryless');
    expect(r.reason).toBe('siLo-log-dominant');
  });
});

describe('contextPollution — ablation attribution', () => {
  it('names the decisive gate: removing format flips, removing budget does not', () => {
    const r = contextPollution(inputOf('ablation-decisive-format'));
    expect(r.ablations).toHaveLength(2);
    const format = r.ablations.find((a) => a.id === 'a-format');
    const budget = r.ablations.find((a) => a.id === 'a-budget');
    expect(format).toMatchObject({
      removedSignal: 'format',
      beforeVerdict: 'memoryless',
      afterVerdict: 'trim',
      changed: true,
    });
    expect(budget).toMatchObject({
      removedSignal: 'budget',
      beforeVerdict: 'memoryless',
      afterVerdict: 'memoryless',
      changed: false,
    });
  });
});

describe('contextPollution — registered constants', () => {
  it('uses the pre-registered floor, threshold and closed kind vocabulary', () => {
    expect(LOG_SHARE_FLOOR_MILLI).toBe(500);
    expect(TOKEN_THRESHOLD).toBe(600);
    expect([...ITEM_KINDS]).toEqual(['current-context', 'task-log', 'feedback-log', 'lesson']);
  });
});

describe('contextPollution — guards refuse, never default', () => {
  const base = (): ContextPollutionInput => ({
    id: 'cp-1',
    inputTokens: 800,
    outputTokens: 200,
    budgetTokens: 2000,
    items: [
      { id: 'cur', kind: 'current-context', tokens: 900 },
      { id: 'log', kind: 'task-log', tokens: 100 },
    ],
  });

  it('refuses a blank id', () => {
    expect(() => contextPollution({ ...base(), id: ' ' })).toThrow();
  });
  it('refuses negative or non-integer token counts', () => {
    expect(() => contextPollution({ ...base(), inputTokens: -1 })).toThrow();
    expect(() => contextPollution({ ...base(), outputTokens: 1.5 })).toThrow();
    expect(() => contextPollution({ ...base(), budgetTokens: -1 })).toThrow();
  });
  it('refuses a non-array item set', () => {
    expect(() => contextPollution({ ...base(), items: 'no' as unknown as [] })).toThrow();
  });
  it('refuses a malformed item', () => {
    expect(() => contextPollution({ ...base(), items: [{ id: ' ', kind: 'task-log', tokens: 1 }] })).toThrow();
    expect(() => contextPollution({ ...base(), items: [{ id: 'x', kind: 'bogus', tokens: 1 } as never] })).toThrow();
    expect(() => contextPollution({ ...base(), items: [{ id: 'x', kind: 'task-log', tokens: -1 }] })).toThrow();
    expect(() => contextPollution({ ...base(), items: [null as never] })).toThrow();
    expect(() => contextPollution({ ...base(), items: [[] as never] })).toThrow();
  });
  it('refuses duplicate item ids', () => {
    expect(() => contextPollution({
      ...base(),
      items: [
        { id: 'x', kind: 'current-context', tokens: 1 },
        { id: 'x', kind: 'lesson', tokens: 1 },
      ],
    })).toThrow();
  });
  it('refuses malformed ablations', () => {
    expect(() => contextPollution({ ...base(), ablations: 'no' as unknown as [] })).toThrow();
    expect(() => contextPollution({ ...base(), ablations: [null as never] })).toThrow();
    expect(() => contextPollution({ ...base(), ablations: [[] as never] })).toThrow();
    expect(() => contextPollution({ ...base(), ablations: [{ id: ' ', removedSignal: 'budget' }] })).toThrow();
    expect(() => contextPollution({ ...base(), ablations: [{ id: 'a', removedSignal: 'bogus' } as never] })).toThrow();
    expect(() => contextPollution({
      ...base(),
      ablations: [{ id: 'a', removedSignal: 'budget' }, { id: 'a', removedSignal: 'format' }],
    })).toThrow();
  });
});
