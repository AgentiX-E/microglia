/**
 * Behaviour tests for R258 schema-drift gate — the replay-time interface-fingerprint gate that stops an agent
 * from copying an experience that was correct when written but wrong after a silent tool change.
 *
 * Every numeric expectation is hand-derived from the registered ladder and the reported findings of
 * Experience Rot ( arXiv 2611.20922 ): stale experience 23% < no-experience 63%; read-back 91% and
 * docs-in-task 99% recover it; announcing the update 50% barely helps; docs-in-system 29% is harmful;
 * conversation history 47% is the most rot-prone carrier. No published score is imported as a microglia score.
 */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import {
  schemaDrift,
  ROT_FLOOR_MILLI,
  CARRIER_ROT_MILLI,
  CARRIER_COST_MICROS,
  CARRIERS,
  DOCS_PLACEMENTS,
  type SchemaDriftInput,
} from '../schema-drift.js';

const ROOT = process.cwd() + '/';
const fixture = JSON.parse(
  readFileSync(`${ROOT}eval/fixtures/schema-drift.json`, 'utf8'),
) as { cases: readonly { id: string; input: SchemaDriftInput }[] };

const inputOf = (id: string): SchemaDriftInput => {
  const found = fixture.cases.find((c) => c.id === id);
  if (!found) throw new Error(`fixture case not found: ${id}`);
  return found.input;
};

describe('schemaDrift — registered ladder', () => {
  it('admits a current fingerprint on a rot-resistant carrier', () => {
    const r = schemaDrift(inputOf('current'));
    expect(r.verdict).toBe('admit');
    expect(r.reason).toBe('current');
    expect(r.decidingSignal).toBe('none');
    expect(r.driftCount).toBe(0);
    expect(r.keptIds).toEqual(['e1']);
  });

  it('withholds a silently rotted experience (stale beats no experience)', () => {
    const r = schemaDrift(inputOf('silent-rot'));
    expect(r.verdict).toBe('withhold');
    expect(r.reason).toBe('silent-rot');
    expect(r.driftCount).toBe(1);
    expect(r.keptIds).toEqual([]);
  });

  it('withholds a stale value set even when the fields are intact', () => {
    const r = schemaDrift(inputOf('stale-value-only'));
    expect(r.verdict).toBe('withhold');
    expect(r.reason).toBe('silent-rot');
    expect(r.driftCount).toBe(1);
  });

  it('does not let an announcement change the verdict', () => {
    const silent = schemaDrift(inputOf('silent-rot'));
    const announced = schemaDrift(inputOf('announce-does-not-help'));
    expect(announced.announcedUpdate).toBe(true);
    expect(announced.verdict).toBe(silent.verdict);
    expect(announced.reason).toBe(silent.reason);
  });

  it('withholds when docs sit only in the system prompt (actively harmful)', () => {
    const r = schemaDrift(inputOf('system-prompt-rot'));
    expect(r.verdict).toBe('withhold');
    expect(r.reason).toBe('system-prompt-rot');
    expect(r.decidingSignal).toBe('docs-placement');
  });

  it('reweights a rotted experience that read-back can verify', () => {
    const r = schemaDrift(inputOf('read-back-rescues'));
    expect(r.verdict).toBe('reweight');
    expect(r.reason).toBe('drift-reweighted');
    expect(r.keptIds).toEqual([]);
  });

  it('reweights a rotted experience when docs sit in the task message', () => {
    const r = schemaDrift(inputOf('docs-in-task-rescues'));
    expect(r.verdict).toBe('reweight');
    expect(r.reason).toBe('drift-reweighted');
  });

  it('lets read-back outrank a harmful system placement', () => {
    const r = schemaDrift(inputOf('readback-beats-system'));
    expect(r.verdict).toBe('reweight');
    expect(r.reason).toBe('drift-reweighted');
  });

  it('reweights a current fingerprint carried in rot-prone conversation history', () => {
    const r = schemaDrift(inputOf('stale-carrier'));
    expect(r.verdict).toBe('reweight');
    expect(r.reason).toBe('stale-carrier');
    expect(r.decidingSignal).toBe('carrier');
    expect(r.staleCarrierCount).toBe(1);
    expect(r.keptIds).toEqual(['e1']);
  });

  it('admits a memory-file carrier above the rot floor', () => {
    const r = schemaDrift(inputOf('carrier-floor'));
    expect(r.verdict).toBe('admit');
    expect(r.reason).toBe('current');
    expect(r.staleCarrierCount).toBe(0);
    expect(r.keptIds).toEqual(['e1']);
  });

  it('treats an empty experience set as the novice arm, admitting nothing', () => {
    const r = schemaDrift(inputOf('no-experience'));
    expect(r.verdict).toBe('admit');
    expect(r.reason).toBe('current');
    expect(r.experienceCount).toBe(0);
    expect(r.keptIds).toEqual([]);
  });

  it('lets the strictest rung win when drift, carrier and system placement co-fire', () => {
    const r = schemaDrift(inputOf('priority-mixed'));
    expect(r.verdict).toBe('withhold');
    expect(r.reason).toBe('system-prompt-rot');
    expect(r.staleCarrierCount).toBe(1);
  });
});

describe('schemaDrift — ablation attribution', () => {
  it('names drift as decisive; carrier and docs placement are not', () => {
    const r = schemaDrift(inputOf('priority-mixed'));
    expect(r.ablations).toHaveLength(3);
    const drift = r.ablations.find((a) => a.id === 'a-drift');
    const carrier = r.ablations.find((a) => a.id === 'a-carrier');
    const docs = r.ablations.find((a) => a.id === 'a-docs');
    expect(drift).toMatchObject({
      removedSignal: 'drift',
      beforeVerdict: 'withhold',
      afterVerdict: 'reweight',
      changed: true,
    });
    expect(carrier).toMatchObject({ beforeVerdict: 'withhold', afterVerdict: 'withhold', changed: false });
    expect(docs).toMatchObject({ beforeVerdict: 'withhold', afterVerdict: 'withhold', changed: false });
  });

  it('names verification as decisive on a rescued case', () => {
    const r = schemaDrift(inputOf('verification-decisive'));
    expect(r.ablations).toHaveLength(1);
    expect(r.ablations[0]).toMatchObject({
      removedSignal: 'verification',
      beforeVerdict: 'reweight',
      afterVerdict: 'withhold',
      changed: true,
    });
  });
});

describe('schemaDrift — registered constants', () => {
  it('pins the rot floor, the carrier rot/cost table and the closed vocabularies', () => {
    expect(ROT_FLOOR_MILLI).toBe(500);
    expect([...CARRIERS]).toEqual(['conversation', 'memory-file', 'retrieval', 'skill']);
    expect([...DOCS_PLACEMENTS]).toEqual(['none', 'system', 'task']);
    expect(CARRIER_ROT_MILLI.conversation).toBe(470);
    expect(CARRIER_ROT_MILLI['memory-file']).toBe(720);
    expect(CARRIER_ROT_MILLI.retrieval).toBe(760);
    expect(CARRIER_ROT_MILLI.skill).toBe(610);
    expect(CARRIER_COST_MICROS.conversation).toBe(530);
    expect(CARRIER_COST_MICROS.retrieval).toBe(200);
  });
});

describe('schemaDrift — guards refuse, never default', () => {
  const base = (): SchemaDriftInput => ({
    id: 'sd-1',
    liveSchema: { fields: ['guests'], values: ['p0'] },
    experience: [{ id: 'e1', carrier: 'retrieval', fields: ['guests'], values: ['p0'] }],
    remedies: { announcedUpdate: false, readBack: false, docsPlacement: 'none' },
  });

  it('refuses a blank id', () => {
    expect(() => schemaDrift({ ...base(), id: ' ' })).toThrow();
  });
  it('refuses malformed live schema', () => {
    expect(() => schemaDrift({ ...base(), liveSchema: null as never })).toThrow();
    expect(() => schemaDrift({ ...base(), liveSchema: { fields: 'no', values: [] } as never })).toThrow();
    expect(() => schemaDrift({ ...base(), liveSchema: { fields: [], values: 'no' } as never })).toThrow();
    expect(() => schemaDrift({
      ...base(),
      liveSchema: { fields: ['a', 'a'], values: [] },
    })).toThrow();
    expect(() => schemaDrift({
      ...base(),
      liveSchema: { fields: [], values: ['v', 'v'] },
    })).toThrow();
  });
  it('refuses a non-array experience set', () => {
    expect(() => schemaDrift({ ...base(), experience: 'no' as unknown as [] })).toThrow();
  });
  it('refuses a malformed experience item', () => {
    expect(() => schemaDrift({ ...base(), experience: [null as never] })).toThrow();
    expect(() => schemaDrift({ ...base(), experience: [[] as never] })).toThrow();
    expect(() => schemaDrift({ ...base(), experience: [{ ...base().experience[0], id: ' ' }] })).toThrow();
    expect(() => schemaDrift({ ...base(), experience: [{ ...base().experience[0], carrier: 'bogus' as never }] })).toThrow();
    expect(() => schemaDrift({ ...base(), experience: [{ ...base().experience[0], fields: 'no' as never }] })).toThrow();
    expect(() => schemaDrift({ ...base(), experience: [{ ...base().experience[0], values: 'no' as never }] })).toThrow();
  });
  it('refuses blank tokens in any fingerprint array', () => {
    expect(() => schemaDrift({ ...base(), liveSchema: { fields: [' '], values: [] } })).toThrow();
    expect(() => schemaDrift({ ...base(), liveSchema: { fields: [], values: [' '] } })).toThrow();
    expect(() => schemaDrift({ ...base(), experience: [{ ...base().experience[0], fields: [' '] }] })).toThrow();
    expect(() => schemaDrift({ ...base(), experience: [{ ...base().experience[0], values: [' '] }] })).toThrow();
  });
  it('refuses duplicate experience ids and duplicate fingerprint tokens', () => {
    expect(() => schemaDrift({
      ...base(),
      experience: [base().experience[0], base().experience[0]],
    })).toThrow();
    expect(() => schemaDrift({
      ...base(),
      experience: [{ ...base().experience[0], fields: ['a', 'a'] }],
    })).toThrow();
    expect(() => schemaDrift({
      ...base(),
      experience: [{ ...base().experience[0], values: ['v', 'v'] }],
    })).toThrow();
  });
  it('refuses malformed remedies', () => {
    expect(() => schemaDrift({ ...base(), remedies: null as never })).toThrow();
    expect(() => schemaDrift({
      ...base(),
      remedies: { announcedUpdate: 'yes', readBack: false, docsPlacement: 'none' } as never,
    })).toThrow();
    expect(() => schemaDrift({
      ...base(),
      remedies: { announcedUpdate: false, readBack: 1, docsPlacement: 'none' } as never,
    })).toThrow();
    expect(() => schemaDrift({
      ...base(),
      remedies: { announcedUpdate: false, readBack: false, docsPlacement: 'bogus' } as never,
    })).toThrow();
  });
  it('refuses malformed ablations', () => {
    expect(() => schemaDrift({ ...base(), ablations: 'no' as unknown as [] })).toThrow();
    expect(() => schemaDrift({ ...base(), ablations: [null as never] })).toThrow();
    expect(() => schemaDrift({ ...base(), ablations: [[] as never] })).toThrow();
    expect(() => schemaDrift({ ...base(), ablations: [{ id: ' ', removedSignal: 'drift' }] })).toThrow();
    expect(() => schemaDrift({ ...base(), ablations: [{ id: 'a', removedSignal: 'bogus' } as never] })).toThrow();
    expect(() => schemaDrift({
      ...base(),
      ablations: [{ id: 'a', removedSignal: 'drift' }, { id: 'a', removedSignal: 'carrier' }],
    })).toThrow();
  });
});
