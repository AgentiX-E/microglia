/**
 * Behaviour tests for R266 stability-plasticity — the write/recall-time answer to MemProbe
 * (Ding & Wu, EMNLP 2026 Main, arXiv 2609.30558). Memory is reconstructive and shaped by interference,
 * source reliability, reinforcement and reactivation; four cognitive paradigms decide when a memory should be
 * updated, preserved or treated as uncertain. Systems with similar aggregate scores exhibit distinct behavioural
 * profiles — so the downstream accuracy is inert here and never enters the decision.
 *
 * A corroborated strong interference inside the reconsolidation window overwrites (plasticity); an unconfirmed
 * unreliable source is marked uncertain; a strong interference outside the window is only reweighted; a memory
 * whose consolidation tops the interference is preserved (stability). Three falsifiable boundaries are pinned:
 * a single corroboration rescues an unreliable source, the reconsolidation window is necessary for overwrite,
 * and consolidation tops interference even inside the window. Published scores are registered as binding-only
 * constants, never scored.
 */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import {
  stabilityPlasticity,
  MEMPROBE_RATES_MILLI,
  SP_VERDICTS,
  SP_REASONS,
  SP_SIGNALS,
  SP_ABLATABLE_SIGNALS,
  type StabilityPlasticityInput,
} from '../stability-plasticity.js';

const ROOT = process.cwd() + '/';
const fixture = JSON.parse(
  readFileSync(`${ROOT}eval/fixtures/stability-plasticity.json`, 'utf8'),
) as { cases: readonly { id: string; input: StabilityPlasticityInput }[] };

const inputOf = (id: string): StabilityPlasticityInput => {
  const found = fixture.cases.find((c) => c.id === id);
  if (!found) throw new Error(`fixture case not found: ${id}`);
  return found.input;
};

describe('stabilityPlasticity — registered vocabulary', () => {
  it('exports the closed ordered vocabularies', () => {
    expect(SP_VERDICTS).toEqual(['preserve', 'reweight', 'overwrite', 'uncertain']);
    expect(SP_REASONS).toEqual([
      'no-challenges', 'consolidated', 'interference-reweight', 'reconsolidation-overwrite',
      'misinformation-unconfirmed',
    ]);
    expect(SP_SIGNALS).toEqual(['none', 'consolidation', 'interference', 'reconsolidation-window', 'source']);
    expect(SP_ABLATABLE_SIGNALS).toEqual(['source', 'corroboration', 'interference', 'reconsolidation-window']);
  });

  it('registers the published MemProbe scores as binding-only constants', () => {
    expect(MEMPROBE_RATES_MILLI).toEqual({
      fullContext: 888, amem: 884, mem0: 415, langmem: 652,
      graphiti: 625, memoryos: 603, episodes: 56, paradigms: 4,
    });
  });
});

describe('stabilityPlasticity — registered ladder', () => {
  it('vacuously preserves an empty challenge set', () => {
    const r = stabilityPlasticity(inputOf('empty'));
    expect(r.verdict).toBe('preserve');
    expect(r.reason).toBe('no-challenges');
    expect(r.decidingSignal).toBe('none');
    expect(r.challengeCount).toBe(0);
    expect(r.instabilityMilli).toBe(0);
    expect(r.uncertainIds).toEqual([]);
  });

  it('preserves a consolidated memory with no strong interference', () => {
    const r = stabilityPlasticity(inputOf('consolidated'));
    expect(r.verdict).toBe('preserve');
    expect(r.reason).toBe('consolidated');
    expect(r.preservedCount).toBe(1);
    expect(r.preservedIds).toEqual(['c1']);
    expect(r.instabilityMilli).toBe(0);
  });

  it('preserves inside the window when consolidation tops interference (falsifiable boundary)', () => {
    const r = stabilityPlasticity(inputOf('consolidated-in-window'));
    expect(r.verdict).toBe('preserve');
    expect(r.reason).toBe('consolidated');
    expect(r.overwriteCount).toBe(0);
  });

  it('only reweights strong reliable interference outside the window', () => {
    const r = stabilityPlasticity(inputOf('interference-reweight'));
    expect(r.verdict).toBe('reweight');
    expect(r.reason).toBe('interference-reweight');
    expect(r.decidingSignal).toBe('interference');
    expect(r.reweightCount).toBe(1);
    expect(r.reweightedIds).toEqual(['c1']);
    expect(r.instabilityMilli).toBe(0);
  });

  it('overwrites a corroborated strong interference inside the window', () => {
    const r = stabilityPlasticity(inputOf('reconsolidation-overwrite'));
    expect(r.verdict).toBe('overwrite');
    expect(r.reason).toBe('reconsolidation-overwrite');
    expect(r.decidingSignal).toBe('reconsolidation-window');
    expect(r.overwriteCount).toBe(1);
    expect(r.overwrittenIds).toEqual(['c1']);
    expect(r.instabilityMilli).toBe(1000);
  });

  it('marks an unconfirmed unreliable source uncertain even under strong interference', () => {
    const r = stabilityPlasticity(inputOf('misinformation-unconfirmed'));
    expect(r.verdict).toBe('uncertain');
    expect(r.reason).toBe('misinformation-unconfirmed');
    expect(r.decidingSignal).toBe('source');
    expect(r.unconfirmedCount).toBe(1);
    expect(r.uncertainIds).toEqual(['c1']);
    expect(r.instabilityMilli).toBe(1000);
  });

  it('lets a single corroboration rescue an unreliable source (falsifiable boundary)', () => {
    const r = stabilityPlasticity(inputOf('corroboration-rescues'));
    expect(r.verdict).toBe('overwrite');
    expect(r.reason).toBe('reconsolidation-overwrite');
    expect(r.unconfirmedCount).toBe(0);
  });

  it('reweights an unreliable-but-corroborated challenge outside the window', () => {
    const r = stabilityPlasticity(inputOf('unreliable-corroborated-outside'));
    expect(r.verdict).toBe('reweight');
    expect(r.reason).toBe('interference-reweight');
    expect(r.overwriteCount).toBe(0);
  });

  it('echoes inert downstreamAccuracy without consulting it', () => {
    const a = stabilityPlasticity(inputOf('reconsolidation-overwrite'));
    const b = stabilityPlasticity(inputOf('interference-reweight'));
    // one case is registered downstream-true, the other downstream-false; verdict follows the ladder, not the flag
    expect(a.downstreamAccuracy).toBe(true);
    expect(b.downstreamAccuracy).toBe(false);
    expect(a.verdict).toBe('overwrite');
    expect(b.verdict).toBe('reweight');
  });

  it('lets the strictest verdict win on mixed cases', () => {
    const m = stabilityPlasticity(inputOf('mixed-uncertain-wins'));
    expect(m.verdict).toBe('uncertain');
    expect(m.reason).toBe('misinformation-unconfirmed');
    expect(m.unconfirmedCount).toBe(1);
    expect(m.overwriteCount).toBe(1);
    expect(m.reweightCount).toBe(1);

    const o = stabilityPlasticity(inputOf('mixed-overwrite-wins'));
    expect(o.verdict).toBe('overwrite');
    expect(o.reason).toBe('reconsolidation-overwrite');
    expect(o.preservedCount).toBe(1);
  });

  it('computes a partial instability ratio', () => {
    const r = stabilityPlasticity(inputOf('instability-partial'));
    expect(r.challengeCount).toBe(4);
    expect(r.overwriteCount).toBe(1);
    expect(r.unconfirmedCount).toBe(1);
    expect(r.instabilityMilli).toBe(500);
  });
});

describe('stabilityPlasticity — ablations', () => {
  it('each ablation reports whether the verdict flipped', () => {
    const cases = ['ablation-source', 'ablation-window', 'ablation-interference', 'ablation-corroboration'];
    for (const id of cases) {
      const r = stabilityPlasticity(inputOf(id));
      expect(r.ablations).toHaveLength(1);
      const a = r.ablations[0]!;
      expect(a.changed).toBe(a.beforeVerdict !== a.afterVerdict);
    }
    // source ablation: uncertain -> reweight
    expect(stabilityPlasticity(inputOf('ablation-source')).ablations[0]!.changed).toBe(true);
    // window ablation: overwrite -> reweight
    expect(stabilityPlasticity(inputOf('ablation-window')).ablations[0]!.changed).toBe(true);
    // interference ablation: reweight -> preserve
    expect(stabilityPlasticity(inputOf('ablation-interference')).ablations[0]!.changed).toBe(true);
    // corroboration ablation: overwrite -> uncertain
    expect(stabilityPlasticity(inputOf('ablation-corroboration')).ablations[0]!.changed).toBe(true);
  });

  it('reports all four ablations; the first-priority rung shadows the others', () => {
    const r = stabilityPlasticity(inputOf('ablation-all-four'));
    expect(r.ablations).toHaveLength(4);
    // The case is an unconfirmed unreliable source — the misinformation-unconfirmed rung fires first.
    // Neutralising source removes that first rung and flips the verdict; neutralising corroboration,
    // interference or window while the source stays unreliable cannot unmask it (the shadow is a real
    // property of the priority ladder, not a reason to expect four flips).
    expect(r.ablations[0]!.changed).toBe(true);   // source
    expect(r.ablations[1]!.changed).toBe(false);  // corroboration
    expect(r.ablations[2]!.changed).toBe(false);  // interference
    expect(r.ablations[3]!.changed).toBe(false);  // reconsolidation-window
    expect(r.ablations.every((a) => a.changed === (a.beforeVerdict !== a.afterVerdict))).toBe(true);
  });
});

describe('stabilityPlasticity — refuses malformed input', () => {
  const base = inputOf('consolidated');
  it('refuses a blank id', () => {
    expect(() => stabilityPlasticity({ ...base, id: '  ' })).toThrow();
  });
  it('refuses a non-array challenges', () => {
    expect(() => stabilityPlasticity({ ...base, challenges: 'no' as never })).toThrow();
  });
  it('refuses a malformed challenge', () => {
    expect(() => stabilityPlasticity({ ...base, challenges: [{ id: 'c' } as never] })).toThrow();
  });
  it('refuses a negative count', () => {
    const c = base.challenges[0]!;
    expect(() => stabilityPlasticity({ ...base, challenges: [{ ...c, interference: -1 }] })).toThrow();
  });
  it('refuses a duplicate challenge id', () => {
    const c = base.challenges[0]!;
    expect(() => stabilityPlasticity({ ...base, challenges: [c, c] })).toThrow();
  });
  it('refuses a non-boolean inert flag', () => {
    expect(() => stabilityPlasticity({ ...base, downstreamAccuracy: 'yes' as never })).toThrow();
  });
  it('refuses a non-array ablations', () => {
    expect(() => stabilityPlasticity({ ...base, ablations: 'no' as never })).toThrow();
  });
  it('refuses a malformed ablation', () => {
    expect(() => stabilityPlasticity({ ...base, ablations: [{ id: '' } as never] })).toThrow();
  });
  it('refuses an unknown ablation signal', () => {
    expect(() => stabilityPlasticity({ ...base, ablations: [{ id: 'a', removedSignal: 'bogus' } as never] })).toThrow();
  });
  it('refuses a duplicate ablation id', () => {
    const a = { id: 'a', removedSignal: 'source' as const };
    expect(() => stabilityPlasticity({ ...base, ablations: [a, a] })).toThrow();
  });
});
