/**
 * Preference mining: signal scoring (evaluator, field, callable), group de-correlation and
 * deterministic hard-pair selection with anchors and per-task caps.
 */
import { describe, expect, it } from 'vitest';
import { EVALUATOR_PROGRAM_SCHEMA, type EvaluatorProgram } from '../../protocol/evaluator-program.js';
import { normalisePreferencePair, type PreferencePair } from '../../protocol/preference.js';
import type { CandidateObservation } from '../score.js';
import {
  EVALUATOR_MINING_SCHEMA,
  groupVotes,
  scoreSignals,
  selectHardPairs,
  type PreferenceSignal,
  type SignalScore,
  type SignalVerdict,
} from '../mining.js';

function program(): EvaluatorProgram {
  return {
    schema: EVALUATOR_PROGRAM_SCHEMA,
    id: 'mining-fixture',
    promptVersion: 'prompt/1',
    sheet: [],
    groups: [
      {
        id: 'g',
        fields: [
          { id: 'accuracy', definition: 'accurate?', values: ['high', 'low'], ordered: true, direction: 'higher-better', na: true },
          { id: 'notes', definition: 'notes', list: true, na: true },
        ],
      },
    ],
    rules: [
      { field: 'accuracy', utilities: { high: 1, low: -1 } },
      { field: 'notes', utilities: { helpful: 2, noisy: -2 } },
    ],
    retired: [],
  };
}

function pair(index: number, over: { task?: string; outcome?: PreferencePair['outcome'] } = {}): PreferencePair {
  return normalisePreferencePair({
    task: over.task ?? `task-${String(index % 3)}`,
    a: `a-${String(index)}`,
    b: `b-${String(index)}`,
    outcome: over.outcome ?? 'a',
  });
}

function obs(id: string, accuracy: string | null, notes: readonly string[] | null = []): CandidateObservation {
  return {
    candidate: id,
    sheet: {},
    observations: [
      { field: 'accuracy', value: accuracy },
      { field: 'notes', value: notes },
    ],
  };
}

function observationsFor(entries: Array<{ pair: PreferencePair; a: string | null; b: string | null }>): Map<string, readonly CandidateObservation[]> {
  const map = new Map<string, readonly CandidateObservation[]>();
  for (const entry of entries) {
    map.set(entry.pair.pairId, [obs(entry.pair.a, entry.a), obs(entry.pair.b, entry.b)]);
  }
  return map;
}

type ScoreInput = { pairId: string; group: string; verdict: SignalVerdict; evaluatorId?: string; kind?: PreferenceSignal['kind']; signal?: number; reproducible?: boolean };

function score(entry: ScoreInput): SignalScore {
  return {
    signal: entry.signal ?? 0,
    evaluatorId: entry.evaluatorId ?? entry.group,
    kind: entry.kind ?? 'evaluator',
    group: entry.group,
    reproducible: entry.reproducible ?? true,
    pairId: entry.pairId,
    verdict: entry.verdict,
  };
}

describe('scoreSignals', () => {
  it('scores an evaluator signal, a field signal and a callable signal with group defaults', () => {
    const p = program();
    const first = pair(0);
    const tied = pair(1);
    const map = observationsFor([
      { pair: first, a: 'high', b: 'low' },
      { pair: tied, a: 'high', b: 'high' },
    ]);
    let seen: readonly CandidateObservation[] | undefined;
    const signals: PreferenceSignal[] = [
      { kind: 'evaluator', evaluatorId: 'E1', program: p },
      { kind: 'field', evaluatorId: 'E2', field: 'accuracy', program: p, group: 'field-group' },
      {
        kind: 'callable',
        evaluatorId: 'C1',
        judge: (_pair, observations) => {
          seen = observations;
          return 'b';
        },
      },
    ];
    const scores = scoreSignals(signals, [first, tied], map);
    expect(scores).toHaveLength(6);
    expect(scores[0]).toMatchObject({ signal: 0, evaluatorId: 'E1', kind: 'evaluator', group: 'E1', reproducible: true, verdict: 'a' });
    expect(scores[1]).toMatchObject({ pairId: tied.pairId, verdict: 'tie' });
    expect(scores[2]).toMatchObject({ evaluatorId: 'E2', kind: 'field', group: 'field-group', verdict: 'a' });
    expect(scores[4]).toMatchObject({ kind: 'callable', group: 'C1', reproducible: false, verdict: 'b' });
    expect(seen).toHaveLength(2);
  });

  it('returns b when the second candidate scores higher', () => {
    const p = pair(0);
    const scores = scoreSignals(
      [{ kind: 'evaluator', evaluatorId: 'E1', program: program() }],
      [p],
      observationsFor([{ pair: p, a: 'low', b: 'high' }]),
    );
    expect(scores[0]?.verdict).toBe('b');
  });

  it('abstains when observations are absent, incomplete or carry an invalid program', () => {
    const first = pair(0);
    const map = new Map<string, readonly CandidateObservation[]>([
      [pair(1).pairId, [obs(pair(1).a, 'high', [])]],
    ]);
    const half = pair(2);
    map.set(half.pairId, [obs(half.a, 'high', [])]);
    const signals: PreferenceSignal[] = [
      { kind: 'evaluator', evaluatorId: 'E1', program: { ...program(), id: '' } },
      { kind: 'field', evaluatorId: 'E2', field: 'missing', program: program() },
      { kind: 'field', evaluatorId: 'E3', field: 'notes', program: { ...program(), rules: [] } },
    ];
    const scores = scoreSignals(signals, [first, half], map);
    expect(scores.map((entry) => entry.verdict)).toEqual([
      'abstain', 'abstain',
      'abstain', 'abstain',
      'abstain', 'abstain',
    ]);
  });

  it('abstains when a field has no rules in the program', () => {
    const noNotes = { ...program(), rules: [{ field: 'accuracy', utilities: { high: 1, low: -1 } }] };
    const p = pair(0);
    const scores = scoreSignals(
      [{ kind: 'field', evaluatorId: 'E1', field: 'notes', program: noNotes }],
      [p],
      observationsFor([{ pair: p, a: 'high', b: 'low' }]),
    );
    expect(scores[0]?.verdict).toBe('abstain');
  });

  it('treats a throwing or malformed callable judge as abstain and passes an empty list without observations', () => {
    const p = pair(0);
    let received: readonly CandidateObservation[] | undefined;
    const signals: PreferenceSignal[] = [
      { kind: 'callable', evaluatorId: 'throws', judge: () => { throw new Error('boom'); } },
      { kind: 'callable', evaluatorId: 'undefined', judge: () => undefined },
      { kind: 'callable', evaluatorId: 'bogus', judge: () => 'maybe' as unknown as SignalVerdict },
      {
        kind: 'callable',
        evaluatorId: 'empty',
        judge: (_pair, observations) => {
          received = observations;
          return 'tie';
        },
      },
    ];
    const scores = scoreSignals(signals, [p], new Map());
    expect(scores.map((entry) => entry.verdict)).toEqual(['abstain', 'abstain', 'abstain', 'tie']);
    expect(received).toEqual([]);
  });

  it('abstains when a candidate observation inside the map is malformed', () => {
    const p = pair(0);
    const map = new Map<string, readonly CandidateObservation[]>([
      [
        p.pairId,
        [
          { candidate: p.a, sheet: {}, observations: [{ field: 'ghost', value: 'x' }] },
          obs(p.b, 'low', []),
        ],
      ],
    ]);
    const scores = scoreSignals([{ kind: 'evaluator', evaluatorId: 'E1', program: program() }], [p], map);
    expect(scores[0]?.verdict).toBe('abstain');
  });

  it('refuses signals with a blank evaluator id, field or unknown kind', () => {
    const p = pair(0);
    expect(() => scoreSignals([{ kind: 'evaluator', evaluatorId: ' ', program: program() }], [p], new Map())).toThrow(/evaluatorId/);
    expect(() => scoreSignals([{ kind: 'field', evaluatorId: 'E', field: '', program: program() }], [p], new Map())).toThrow(/field/);
    expect(() => scoreSignals([{ kind: 'other', evaluatorId: 'E' } as unknown as PreferenceSignal], [p], new Map())).toThrow(/kind must be/);
    expect(() => scoreSignals([{ kind: 'evaluator', evaluatorId: 'E', program: program(), group: ' ' }], [p], new Map())).toThrow(/non-empty evaluatorId or group/);
  });
});

describe('groupVotes', () => {
  const pairs = [pair(0), pair(1), pair(2), pair(3)];
  const [p0, p1, p2, p3] = pairs as [PreferencePair, PreferencePair, PreferencePair, PreferencePair];

  it('casts one vote per group and requires a majority inside a group', () => {
    const scores: SignalScore[] = [
      score({ pairId: p0.pairId, group: 'g1', verdict: 'a' }),
      score({ pairId: p0.pairId, group: 'g1', verdict: 'a' }),
      score({ pairId: p0.pairId, group: 'g1', verdict: 'b' }),
      score({ pairId: p0.pairId, group: 'g2', verdict: 'b' }),
    ];
    const votes = groupVotes(scores, [p0], 2);
    expect(votes.get(p0.pairId)).toEqual({ a: 1, b: 1, abstain: 0 });
  });

  it('treats a tied group, explicit ties and abstains as abstain votes', () => {
    const scores: SignalScore[] = [
      score({ pairId: p0.pairId, group: 'g1', verdict: 'a' }),
      score({ pairId: p0.pairId, group: 'g1', verdict: 'b' }),
      score({ pairId: p0.pairId, group: 'g2', verdict: 'tie' }),
    ];
    const votes = groupVotes(scores, [p0], 0);
    expect(votes.get(p0.pairId)).toEqual({ a: 0, b: 0, abstain: 2 });
  });

  it('drops pairs below minVotes and pairs with no scores', () => {
    const scores: SignalScore[] = [
      score({ pairId: p0.pairId, group: 'g1', verdict: 'a' }),
      score({ pairId: p1.pairId, group: 'g1', verdict: 'a' }),
      score({ pairId: p1.pairId, group: 'g2', verdict: 'b' }),
    ];
    const votes = groupVotes(scores, [p0, p1, p2, p3], 2);
    expect([...votes.keys()]).toEqual([p1.pairId]);
    expect(votes.get(p1.pairId)).toEqual({ a: 1, b: 1, abstain: 0 });
  });

  it('refuses a negative or non-finite minVotes', () => {
    expect(() => groupVotes([], [], -1)).toThrow(/minVotes/);
    expect(() => groupVotes([], [], Number.NaN)).toThrow(/minVotes/);
  });
});

describe('selectHardPairs', () => {
  const pairs = [
    pair(0, { task: 't1', outcome: 'a' }),
    pair(1, { task: 't1', outcome: 'tie' }),
    pair(2, { task: 't2', outcome: 'b' }),
    pair(3, { task: 't2', outcome: 'a' }),
    pair(4, { task: 't3', outcome: 'a' }),
    pair(5, { task: 't3', outcome: 'abstain' }),
  ];
  const [p0, p1, p2, p3, p4, p5] = pairs as [
    PreferencePair, PreferencePair, PreferencePair, PreferencePair, PreferencePair, PreferencePair,
  ];

  function scores(): SignalScore[] {
    return [
      score({ pairId: p0.pairId, group: 'g1', verdict: 'a' }),
      score({ pairId: p0.pairId, group: 'g2', verdict: 'b' }),
      score({ pairId: p1.pairId, group: 'g1', verdict: 'a' }),
      score({ pairId: p1.pairId, group: 'g2', verdict: 'a' }),
      score({ pairId: p1.pairId, group: 'g3', verdict: 'b' }),
      score({ pairId: p2.pairId, group: 'g1', verdict: 'a' }),
      score({ pairId: p2.pairId, group: 'g2', verdict: 'b' }),
      score({ pairId: p3.pairId, group: 'g1', verdict: 'b' }),
      score({ pairId: p3.pairId, group: 'g2', verdict: 'b' }),
      score({ pairId: p4.pairId, group: 'g1', verdict: 'a' }),
      score({ pairId: p4.pairId, group: 'g2', verdict: 'b' }),
      score({ pairId: p5.pairId, group: 'g1', verdict: 'a' }),
      score({ pairId: p5.pairId, group: 'g3', verdict: 'a' }),
      score({ pairId: p5.pairId, group: 'g3', verdict: 'b' }),
    ];
  }

  it('selects disjoint hard pairs in margin order, caps per task, and reports the audit', () => {
    const selection = selectHardPairs(pairs, scores(), { n: 3, seed: 11, maxPerTask: 1 });
    expect(selection.selected).toHaveLength(3);
    expect(new Set(selection.selected.map((entry) => entry.pairId)).size).toBe(3);
    expect(new Set(selection.selected.map((entry) => entry.task)).size).toBe(3);
    // The three margin-0 disagreements (p0, p2, p4) fill the quota; the 2-1 split p1 is never reached.
    expect(new Set(selection.selected.map((entry) => entry.pairId))).toEqual(
      new Set([p0.pairId, p2.pairId, p4.pairId]),
    );
    expect(selection.report).toMatchObject({
      schema: EVALUATOR_MINING_SCHEMA,
      considered: 6,
      selected: 3,
      anchors: 0,
      seed: 11,
    });
    expect(selection.report.byGroup.map((entry) => entry.group)).toEqual(['g1', 'g2', 'g3']);
    expect(selection.report.byGroup[0]).toEqual({ group: 'g1', votes: 6, abstain: 0 });
    expect(selection.report.byGroup[1]).toEqual({ group: 'g2', votes: 5, abstain: 0 });
    expect(selection.report.byGroup[2]).toEqual({ group: 'g3', votes: 1, abstain: 1 });
  });

  it('skips a hard pair once its task reaches the per-task cap', () => {
    const pool = [pair(0, { task: 'same' }), pair(1, { task: 'same' })];
    const [a, b] = pool as [PreferencePair, PreferencePair];
    const votes = [a, b].flatMap((entry) => [
      score({ pairId: entry.pairId, group: 'g1', verdict: 'a' }),
      score({ pairId: entry.pairId, group: 'g2', verdict: 'b' }),
    ]);
    const capped = selectHardPairs(pool, votes, { n: 2, seed: 2, maxPerTask: 1 });
    expect(capped.selected).toHaveLength(2);
    expect(capped.report.anchors).toBe(0);
  });

  it('caps hard pairs per task and moves on to another task instead of stopping', () => {
    const pool = [pair(0, { task: 'same' }), pair(1, { task: 'same' }), pair(2, { task: 'other' })];
    const [a, b, c] = pool as [PreferencePair, PreferencePair, PreferencePair];
    const votes = [a, b, c].flatMap((entry) => [
      score({ pairId: entry.pairId, group: 'g1', verdict: 'a' }),
      score({ pairId: entry.pairId, group: 'g2', verdict: 'b' }),
    ]);
    const capped = selectHardPairs(pool, votes, { n: 2, seed: 4, maxPerTask: 1 });
    expect(capped.selected).toHaveLength(2);
    expect(capped.selected.filter((entry) => entry.task === 'same')).toHaveLength(1);
    expect(capped.selected.filter((entry) => entry.task === 'other')).toHaveLength(1);
  });

  it('orders ties by a seeded hash and keeps the order stable for a fixed seed', () => {
    const first = selectHardPairs(pairs, scores(), { n: 2, seed: 3 });
    const second = selectHardPairs(pairs, scores(), { n: 2, seed: 3 });
    expect(second.selected.map((entry) => entry.pairId)).toEqual(first.selected.map((entry) => entry.pairId));
    expect(first.selected.every((entry) => [p0.pairId, p2.pairId, p4.pairId].includes(entry.pairId))).toBe(true);
  });

  it('inserts anchors and fills the remainder deterministically', () => {
    const withAnchors = selectHardPairs(pairs, scores(), { n: 4, seed: 5, anchorShare: 0.5 });
    expect(withAnchors.selected).toHaveLength(4);
    expect(withAnchors.report.anchors).toBe(2);
    expect(new Set(withAnchors.selected.map((entry) => entry.pairId)).size).toBe(4);

    const filled = selectHardPairs(pairs, scores(), { n: 6, seed: 5 });
    expect(filled.selected).toHaveLength(6);
    expect(new Set(filled.selected.map((entry) => entry.pairId)).size).toBe(6);
    expect(filled.report.decisiveLabels).toBe(4);
    expect(filled.report.anchors).toBe(0);

    const allAnchors = selectHardPairs(pairs, scores(), { n: 2, seed: 5, anchorShare: 1 });
    expect(allAnchors.report.anchors).toBe(2);
    expect(allAnchors.selected).toHaveLength(2);
  });

  it('applies minVotes when deciding which pairs disagree', () => {
    const strict = selectHardPairs(pairs, scores(), { n: 2, seed: 1, minVotes: 3 });
    expect(strict.selected).toHaveLength(2);
    expect(strict.selected.map((entry) => entry.pairId)).toContain(p1.pairId);
  });

  it('refuses invalid options', () => {
    expect(() => selectHardPairs(pairs, scores(), { n: -1, seed: 1 })).toThrow(/n must be a non-negative integer/);
    expect(() => selectHardPairs(pairs, scores(), { n: 1.5, seed: 1 })).toThrow(/n must be a non-negative integer/);
    expect(() => selectHardPairs(pairs, scores(), { n: 7, seed: 1 })).toThrow(/must not exceed the pair pool/);
    expect(() => selectHardPairs(pairs, scores(), { n: 1, seed: Number.NaN })).toThrow(/seed must be a finite number/);
    expect(() => selectHardPairs(pairs, scores(), { n: 1, seed: 1, maxPerTask: 0 })).toThrow(/maxPerTask/);
    expect(() => selectHardPairs(pairs, scores(), { n: 1, seed: 1, anchorShare: 1.5 })).toThrow(/anchorShare/);
    expect(() => selectHardPairs(pairs, scores(), { n: 1, seed: 1, anchorShare: Number.NaN })).toThrow(/anchorShare/);
    expect(() => selectHardPairs(pairs, scores(), { n: 1, seed: 1, minVotes: -1 })).toThrow(/minVotes/);
    expect(() => selectHardPairs(pairs, scores(), { n: 1, seed: 1, minVotes: 1.5 })).toThrow(/minVotes/);
  });
});
