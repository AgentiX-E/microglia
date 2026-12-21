/**
 * Deterministic scoring over a validated evaluator program: decisive dominance, declared
 * domains, missing values, conditional rules and tie detection at the tolerance boundary.
 */
import { describe, expect, it } from 'vitest';
import { EVALUATOR_PROGRAM_SCHEMA, type EvaluatorProgram } from '../../protocol/evaluator-program.js';
import {
  compareCandidates,
  scoreEvaluatorProgram,
  type CandidateObservation,
  type ScoreBreakdown,
} from '../score.js';

function program(): EvaluatorProgram {
  return {
    schema: EVALUATOR_PROGRAM_SCHEMA,
    id: 'scoring-fixture',
    promptVersion: 'prompt/1',
    sheet: [{ id: 'lang', definition: 'task language', values: ['en', 'fr'] }],
    groups: [
      {
        id: 'g',
        fields: [
          {
            id: 'accuracy',
            definition: 'accurate?',
            values: ['high', 'mid', 'low'],
            ordered: true,
            direction: 'higher-better',
            na: true,
          },
          { id: 'notes', definition: 'free notes', list: true, na: true },
          { id: 'strict', definition: 'strict check', values: ['ok', 'bad'] },
        ],
      },
    ],
    rules: [
      { field: 'accuracy', utilities: { high: 2, mid: 1 } },
      { field: 'strict', utilities: { ok: 1, bad: -1 }, tier: 'decisive', when: { lang: ['en'] } },
      { field: 'notes', utilities: { helpful: 1, noisy: -3 } },
    ],
    retired: [],
  };
}

const candidate = (over: Partial<CandidateObservation> & { candidate: string }): CandidateObservation => ({
  sheet: { lang: 'en' },
  observations: [],
  ...over,
});

function ok(result: ReturnType<typeof scoreEvaluatorProgram>): Extract<typeof result, { ok: true }> {
  if (!result.ok) throw new Error(`expected ok scoring, got ${result.code}: ${result.detail}`);
  return result;
}

describe('scoreEvaluatorProgram', () => {
  it('scores decisive, additive and list rules and records missing fields', () => {
    const result = ok(scoreEvaluatorProgram(program(), [
      candidate({
        candidate: 'a',
        sheet: { lang: 'en' },
        observations: [
          { field: 'accuracy', value: 'high' },
          { field: 'notes', value: ['helpful', 'helpful', 'unknown'] },
          { field: 'strict', value: 'bad' },
        ],
      }),
      candidate({
        candidate: 'b',
        sheet: { lang: 'fr' },
        observations: [
          { field: 'accuracy', value: null },
          { field: 'notes', value: ['noisy'] },
        ],
      }),
    ]));
    expect(result.scoring).toBe(true);
    const [a, b] = result.scores as [ScoreBreakdown, ScoreBreakdown];
    expect(a.decisive).toBe(-1000);
    expect(a.additive).toBe(3);
    expect(a.total).toBe(-997);
    expect(a.missing).toEqual([]);
    expect(a.byRule.map((rule) => rule.field)).toEqual(['accuracy', 'strict', 'notes']);
    expect(a.byRule[1]).toEqual({ field: 'strict', value: 'bad', contribution: -1000, tier: 'decisive' });
    expect(b.decisive).toBe(0);
    expect(b.additive).toBe(-3);
    expect(b.total).toBe(-3);
    expect(b.missing).toEqual(['accuracy', 'strict']);
    expect(b.byRule.map((rule) => rule.field)).toEqual(['accuracy', 'notes']);
    expect(b.byRule[0]?.value).toBeNull();
  });

  it('lets one decisive token dominate many additive rules', () => {
    const many: CandidateObservation = candidate({
      candidate: 'additive-wins-lots',
      observations: [
        { field: 'accuracy', value: 'high' },
        { field: 'notes', value: ['helpful'] },
      ],
    });
    const decisive: CandidateObservation = candidate({
      candidate: 'decisive',
      observations: [
        { field: 'accuracy', value: 'mid' },
        { field: 'notes', value: [] },
        { field: 'strict', value: 'ok' },
      ],
    });
    const result = ok(scoreEvaluatorProgram(program(), [many, decisive]));
    const comparison = compareCandidates(result.scores);
    expect(comparison.winner).toBe('decisive');
    expect(comparison.tie).toBe(false);
  });

  it('treats a missing utility value as zero', () => {
    const result = ok(scoreEvaluatorProgram(program(), [
      candidate({
        candidate: 'a',
        observations: [
          { field: 'accuracy', value: 'low' },
          { field: 'notes', value: [] },
          { field: 'strict', value: 'ok' },
        ],
      }),
    ]));
    const [a] = result.scores as [ScoreBreakdown];
    expect(a.byRule[0]?.contribution).toBe(0);
    expect(a.total).toBe(1000);
  });

  it('skips conditional rules when the sheet value is absent or outside the condition', () => {
    const result = ok(scoreEvaluatorProgram(program(), [
      candidate({
        candidate: 'a',
        sheet: {},
        observations: [{ field: 'strict', value: 'bad' }],
      }),
    ]));
    const [a] = result.scores as [ScoreBreakdown];
    expect(a.decisive).toBe(0);
    expect(a.byRule.map((rule) => rule.field)).toEqual(['accuracy', 'notes']);
    expect(a.byRule.every((rule) => rule.contribution === 0)).toBe(true);
  });

  it('reports scoring false for a valid zero-rule program', () => {
    const result = ok(scoreEvaluatorProgram({ ...program(), rules: [] }, []));
    expect(result.scoring).toBe(false);
    expect(result.scores).toEqual([]);
  });

  it('refuses an invalid program with MG_E_EVAL_PROGRAM and joined issues', () => {
    const result = scoreEvaluatorProgram({ ...program(), id: '' }, []);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.code).toBe('MG_E_EVAL_PROGRAM');
    expect(result.detail).toContain('id must be a non-empty string');
  });

  it('refuses a non-array observation list', () => {
    const result = scoreEvaluatorProgram(program(), 'nope');
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.code).toBe('MG_E_EVAL_INPUT');
  });

  it('refuses every malformed candidate observation with a named detail', () => {
    const cases: Array<[unknown, string]> = [
      ['candidate', 'candidate observation must be an object'],
      [{ candidate: '' }, 'candidate must be a non-empty string'],
      [{ candidate: 'a', sheet: [], observations: [] }, 'sheet must be an object'],
      [{ candidate: 'a', sheet: { unknown: 'x' }, observations: [] }, 'undeclared sheet field unknown'],
      [{ candidate: 'a', sheet: { lang: 4 }, observations: [] }, 'sheet field lang must be a string'],
      [{ candidate: 'a', sheet: { lang: 'de' }, observations: [] }, 'sheet field lang value de is not declared'],
      [{ candidate: 'a', sheet: {}, observations: 'x' }, 'observations must be an array'],
      [{ candidate: 'a', sheet: {}, observations: ['x'] }, 'observation must be an object'],
      [{ candidate: 'a', sheet: {}, observations: [{ field: '', value: 'x' }] }, 'observation field must be a non-empty string'],
      [{ candidate: 'a', sheet: {}, observations: [{ field: 'ghost', value: 'x' }] }, 'observes an undeclared field ghost'],
      [{ candidate: 'a', sheet: {}, observations: [{ field: 'accuracy', value: 'high' }, { field: 'accuracy', value: 'mid' }] }, 'observes accuracy twice'],
      [{ candidate: 'a', sheet: {}, observations: [{ field: 'strict', value: null }] }, 'field strict does not allow null'],
      [{ candidate: 'a', sheet: {}, observations: [{ field: 'notes', value: 'helpful' }] }, 'field notes expects a list of strings'],
      [{ candidate: 'a', sheet: {}, observations: [{ field: 'notes', value: ['ok', 3] }] }, 'field notes expects a list of strings'],
      [{ candidate: 'a', sheet: {}, observations: [{ field: 'accuracy', value: ['high'] }] }, 'field accuracy expects a single value'],
      [{ candidate: 'a', sheet: {}, observations: [{ field: 'accuracy', value: 'extreme' }] }, 'field accuracy value extreme is not declared'],
    ];
    for (const [raw, expected] of cases) {
      const result = scoreEvaluatorProgram(program(), [raw]);
      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.code).toBe('MG_E_EVAL_INPUT');
        expect(result.detail).toContain(expected);
      }
    }
  });

  it('refuses duplicate candidate ids', () => {
    const result = scoreEvaluatorProgram(program(), [candidate({ candidate: 'a' }), candidate({ candidate: 'a' })]);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.detail).toContain('duplicate candidate a');
  });
});

describe('compareCandidates', () => {
  const breakdown = (name: string, total: number): ScoreBreakdown => ({
    candidate: name,
    total,
    decisive: 0,
    additive: total,
    byRule: [],
    missing: [],
  });

  it('returns a tie with no winner for an empty list', () => {
    expect(compareCandidates([])).toEqual({ winner: null, margin: 0, tie: true });
  });

  it('returns the single candidate as winner with margin zero', () => {
    expect(compareCandidates([breakdown('only', 4)])).toEqual({ winner: 'only', margin: 0, tie: false });
  });

  it('names the winner and the top-two margin', () => {
    const result = compareCandidates([breakdown('a', 3), breakdown('b', 9), breakdown('c', 5)]);
    expect(result).toEqual({ winner: 'b', margin: 4, tie: false });
  });

  it('honours the tie tolerance at its boundary', () => {
    const scores = [breakdown('a', 5), breakdown('b', 4.5)];
    expect(compareCandidates(scores, 0.5)).toEqual({ winner: null, margin: 0.5, tie: true });
    expect(compareCandidates(scores, 0.49)).toEqual({ winner: 'a', margin: 0.5, tie: false });
  });

  it('refuses an invalid tolerance', () => {
    expect(() => compareCandidates([], -1)).toThrow(/tieTolerance/);
    expect(() => compareCandidates([], Number.NaN)).toThrow(/tieTolerance/);
  });
});
