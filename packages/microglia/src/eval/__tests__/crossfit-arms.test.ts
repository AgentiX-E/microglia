import { describe, expect, it } from 'vitest';
import {
  crossfitArmLines,
  crossfitArmReading,
  type CrossfitArmGrid,
} from '../crossfit-arms.js';
import type { ThreeArmArm } from '../three-arm.js';

function arm(name: string, marks: string, servedPacks: number, ids?: readonly string[]): ThreeArmArm {
  return {
    name,
    tasks: [...marks].map((mark, index) => ({
      id: ids?.[index] ?? `t${String(index + 1)}`,
      passedAll: mark === '1',
    })),
    servedPacks,
  };
}

function grid(
  label: string,
  learned: readonly string[],
  patterns: readonly [string, string, string],
  ids?: readonly string[],
  served = 1,
): CrossfitArmGrid {
  return {
    label,
    learned,
    reference: arm('reference', patterns[0], 0, ids),
    held: arm('held', patterns[1], served, ids),
    live: arm('live', patterns[2], served, ids),
  };
}

function twoFolds(): CrossfitArmGrid[] {
  return [
    grid('official', ['t3', 't4'], ['10', '11', '01'], ['t1', 't2']),
    grid('swapped', ['t1', 't2'], ['10', '11', '01'], ['t3', 't4']),
  ];
}

describe('crossfitArmReading', () => {
  it('pools two folds that tile the corpus and decomposes the three contrasts', () => {
    const reading = crossfitArmReading(twoFolds());
    expect(reading.tasks).toBe(4);
    expect(reading.universe).toBe(4);
    expect(reading.complete).toBe(true);
    expect(reading.learned).toBe(4);
    expect(reading.unseen).toBe(0);
    expect(reading.folds.map((fold) => fold.label)).toEqual(['official', 'swapped']);
    expect(reading.folds[0]!.tasks).toBe(2);
    expect(reading.folds[0]!.served).toEqual({ held: 1, live: 1 });
    expect(reading.knowledge.deltaPp).toBe(50);
    expect(reading.knowledge.lost).toBe(0);
    expect(reading.knowledge.gained).toBe(2);
    expect(reading.knowledge.paired).toBe(4);
    expect(reading.selection.deltaPp).toBe(-50);
    expect(reading.selection.lost).toBe(2);
    expect(reading.selection.gained).toBe(0);
    expect(reading.net.deltaPp).toBe(0);
    expect(reading.additivityPp).toBe(0);
    expect(reading.agreeInSign).toEqual({ knowledge: true, selection: true, net: true });
    expect(reading.knowledge.verdict.state).toBeDefined();
  });

  it('is deterministic under the default options and accepts explicit seed and resamples', () => {
    const defaults = crossfitArmReading(twoFolds());
    const explicit = crossfitArmReading(twoFolds(), { seed: 7, resamples: 10_000 });
    expect(explicit.knowledge.ciLowPp).toBe(defaults.knowledge.ciLowPp);
    const seeded = crossfitArmReading(twoFolds(), { seed: 9, resamples: 200 });
    expect(seeded.net.p).toBe(crossfitArmReading(twoFolds(), { seed: 9, resamples: 200 }).net.p);
  });

  it('reports opposite fold directions instead of hiding them in the pool', () => {
    const folds = [
      grid('a', ['t3', 't4'], ['10', '11', '11'], ['t1', 't2']),
      grid('b', ['t1', 't2'], ['11', '10', '10'], ['t3', 't4']),
    ];
    const reading = crossfitArmReading(folds, { resamples: 100 });
    expect(reading.folds[0]!.knowledge.deltaPp).toBe(50);
    expect(reading.folds[1]!.knowledge.deltaPp).toBe(-50);
    expect(reading.knowledge.deltaPp).toBe(0);
    expect(reading.agreeInSign.knowledge).toBe(false);
  });

  it('prints a zero-variance pooled contrast with an infinite MDE rather than a number', () => {
    const flat: CrossfitArmGrid[] = [
      {
        label: 'a',
        learned: ['t3', 't4'],
        reference: arm('reference', '11', 0, ['t1', 't2']),
        held: arm('held', '11', 1, ['t1', 't2']),
        live: arm('live', '11', 1, ['t1', 't2']),
      },
      {
        label: 'b',
        learned: ['t1', 't2'],
        reference: arm('reference', '11', 0, ['t3', 't4']),
        held: arm('held', '11', 1, ['t3', 't4']),
        live: arm('live', '11', 1, ['t3', 't4']),
      },
    ];
    const reading = crossfitArmReading(flat, { resamples: 100 });
    expect(reading.knowledge.detectablePp).toBe(Number.POSITIVE_INFINITY);
    const lines = crossfitArmLines(reading);
    expect(lines[0]).toContain('folds=2 tasks=4/4 complete=yes learned=4 unseen=0');
    expect(lines[1]).toContain("fold 'a': tasks=2 knowledge=0.00pp");
    expect(lines.join('\n')).toContain('mde=inf');
  });

  it('formats every pooled line', () => {
    const lines = crossfitArmLines(crossfitArmReading(twoFolds(), { resamples: 200 }));
    expect(lines[0]).toContain('agree=true/true/true');
    expect(lines[3]).toContain('pooled knowledge (reference -> held): delta=50.00pp');
    expect(lines[4]).toContain('pooled selection (held -> live): delta=-50.00pp');
    expect(lines[5]).toContain('pooled net (reference -> live): delta=0.00pp');
  });

  it('refuses a cross-fit with fewer than two folds or duplicate labels', () => {
    expect(() => crossfitArmReading([twoFolds()[0]!])).toThrow(
      'a cross-fit needs at least two folds, read 1',
    );
    const duplicate = [twoFolds()[0]!, { ...twoFolds()[1]!, label: 'official' }];
    expect(() => crossfitArmReading(duplicate)).toThrow(
      'fold labels must be distinct, read official, official',
    );
  });

  it('refuses a fold that does not name its arms, state its learning half, or list tasks once', () => {
    const wrong = twoFolds();
    wrong[0] = { ...wrong[0]!, reference: { ...wrong[0]!.reference, name: 'control' } };
    expect(() => crossfitArmReading(wrong, { resamples: 50 })).toThrow(
      'a cross-fit fold needs arms named reference, held and live, read control, held, live',
    );
    const silent = twoFolds();
    silent[0] = { ...silent[0]!, learned: undefined as unknown as readonly string[] };
    expect(() => crossfitArmReading(silent, { resamples: 50 })).toThrow(
      "fold 'official' does not say what it learned from",
    );
    const doubled = twoFolds();
    doubled[0] = {
      ...doubled[0]!,
      reference: {
        ...doubled[0]!.reference,
        tasks: [...doubled[0]!.reference.tasks, { id: 't1', passedAll: false }],
      },
    };
    expect(() => crossfitArmReading(doubled, { resamples: 50 })).toThrow(
      "fold 'official' lists task 't1' more than once",
    );
  });

  it('refuses a leak, a task answered twice, and a fold describing another corpus', () => {
    const leak = [grid('official', ['t1', 't2'], ['10', '11', '01'], ['t1', 't2']), twoFolds()[1]!];
    expect(() => crossfitArmReading(leak, { resamples: 50 })).toThrow(
      "fold 'official' evaluates 2 task(s) its store learned from: t1, t2",
    );
    const wide = grid('official', ['t1', 't2', 't3', 't4', 't5', 't6'], ['101010', '101010', '101010'], ['t1', 't2', 't3', 't4', 't5', 't6']);
    const second = grid('swapped', ['t7'], ['1', '1', '1'], ['t7']);
    expect(() => crossfitArmReading([wide, second], { resamples: 50 })).toThrow('and 1 more');
    const overlap = [
      grid('official', ['t3', 't4'], ['10', '11', '01'], ['t1', 't2']),
      grid('swapped', ['t3', 't4'], ['10', '11', '01'], ['t1', 't2']),
    ];
    expect(() => crossfitArmReading(overlap, { resamples: 50 })).toThrow(
      'the same task is evaluated in two folds: t1 (official, swapped), t2 (official, swapped)',
    );
    const other = [
      grid('official', ['t3', 't4'], ['10', '11', '01']),
      grid('swapped', ['t5'], ['1', '1', '1']),
    ];
    expect(() => crossfitArmReading(other, { resamples: 50 })).toThrow(
      "fold 'swapped' describes a different corpus than 'official' (2 against 4 task(s))",
    );
  });

  it('reports an incomplete cross-fit when the folds do not tile the corpus', () => {
    const threeTask = [
      grid('a', ['t2', 't3'], ['1', '1', '1'], ['t1']),
      grid('b', ['t1', 't3'], ['1', '1', '1'], ['t2']),
    ];
    const reading = crossfitArmReading(threeTask, { resamples: 50 });
    expect(reading.tasks).toBe(2);
    expect(reading.universe).toBe(3);
    expect(reading.complete).toBe(false);
    expect(reading.learned).toBe(3);
    expect(crossfitArmLines(reading)[0]).toContain('complete=no');
  });

  it('passes the three-arm task-set refusal through', () => {
    const mismatched = twoFolds();
    mismatched[0] = {
      ...mismatched[0]!,
      live: { ...mismatched[0]!.live, tasks: [{ id: 't1', passedAll: true }] },
    };
    expect(() => crossfitArmReading(mismatched, { resamples: 50 })).toThrow(
      'did not score the same tasks as',
    );
  });
});
