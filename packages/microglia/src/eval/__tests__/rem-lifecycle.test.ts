/**
 * REM use-side memory lifecycle is deterministic arithmetic over a committed fixture.
 * These tests pin every branch: field validation, form coverage, compression, gate trigger
 * (genuine verification failure only, test-file edits suppressed), single-exposure eviction,
 * lifecycle ablation, the three-ordering verdict, recipient misfit, byte-for-byte `check`,
 * print lines, and a smoke over the real fixture so the narrative cannot drift.
 */
import { describe, expect, it } from 'vitest';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import {
  REM_LIFECYCLE_METRIC,
  REM_LIFECYCLE_SCHEMA,
  FORMS,
  LIFECYCLE_CONFIGS,
  buildRemLifecycle,
  checkRemLifecycle,
  compressionRatio,
  remFixtureSha256,
  formCoverage,
  gateTrigger,
  isMisfitRecipient,
  remLifecycleLines,
} from '../rem-lifecycle';
import type { RemLifecycleInput, LifecycleEvent, RecipientInput, FormInput } from '../rem-lifecycle';

const here = path.dirname(fileURLToPath(import.meta.url));
const fixturePath = path.resolve(here, '../../../../../eval/fixtures/rem-lifecycle.json');

function loadFixture(): RemLifecycleInput {
  const bytes = readFileSync(fixturePath);
  const parsed = JSON.parse(bytes.toString('utf8'));
  return { ...parsed, source: { ...parsed.source, sha256: createHash('sha256').update(bytes).digest('hex') } };
}

function baseInput(): RemLifecycleInput {
  return loadFixture();
}

describe('rem-lifecycle pure helpers', () => {
  it('computes form coverage as the share of identifiers later used by the agent', () => {
    const form: FormInput = { identifiers: ['a', 'b', 'c', 'd'] };
    const usage = new Set(['a', 'c']);
    expect(formCoverage(form, usage)).toBe(0.5);
  });

  it('returns zero coverage when a form has no identifiers', () => {
    expect(formCoverage({ identifiers: [] }, new Set(['a']))).toBe(0);
  });

  it('computes compression as trajectory tokens divided by document tokens', () => {
    expect(compressionRatio(84000, 270)).toBe(311.11);
  });

  it('rejects non-positive document tokens in compression', () => {
    expect(() => compressionRatio(84000, 0)).toThrow(/positive/);
  });

  it('rejects negative trajectory tokens in compression', () => {
    expect(() => compressionRatio(-1, 270)).toThrow(/non-negative/);
  });

  it('fires the gate on the first genuine verification failure', () => {
    const events: LifecycleEvent[] = [
      { step: 2, kind: 'test-file-edit', genuineVerifyFail: false },
      { step: 5, kind: 'verify-fail', genuineVerifyFail: true },
      { step: 9, kind: 'verify-fail', genuineVerifyFail: true },
    ];
    expect(gateTrigger(events)).toBe(5);
  });

  it('returns null when no genuine verification failure occurs', () => {
    const events: LifecycleEvent[] = [
      { step: 2, kind: 'test-file-edit', genuineVerifyFail: false },
      { step: 7, kind: 'reformat', genuineVerifyFail: false },
    ];
    expect(gateTrigger(events)).toBeNull();
  });

  it('flags a recipient only when it is high-baseline and degraded by memory', () => {
    const high: RecipientInput = { model: 'opus48', baseline: 47.5, withMemory: 39.4 };
    expect(isMisfitRecipient(high, 47)).toBe(true);
  });

  it('does not flag a low-baseline recipient that improved', () => {
    const low: RecipientInput = { model: 'sonnet45', baseline: 24.9, withMemory: 27.6 };
    expect(isMisfitRecipient(low, 47)).toBe(false);
  });

  it('does not flag a high-baseline recipient that gained from memory', () => {
    const highGain: RecipientInput = { model: 'opus48', baseline: 48, withMemory: 50 };
    expect(isMisfitRecipient(highGain, 47)).toBe(false);
  });

  it('does not flag a recipient exactly at the baseline threshold', () => {
    const atThreshold: RecipientInput = { model: 'edge', baseline: 47, withMemory: 40 };
    expect(isMisfitRecipient(atThreshold, 47)).toBe(false);
  });

  it('computes the fixture sha256 digest helper', () => {
    expect(remFixtureSha256(Buffer.from('abc', 'utf8'))).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
  });
});

describe('rem-lifecycle validation', () => {
  it('rejects a schema mismatch', () => {
    const inp = baseInput();
    (inp as { schema: string }).schema = 'microglia.rem-lifecycle/9';
    expect(() => buildRemLifecycle(inp)).toThrow(/schema mismatch/);
  });

  it('rejects an empty source path', () => {
    const inp = baseInput();
    inp.source = { ...inp.source, path: '' };
    expect(() => buildRemLifecycle(inp)).toThrow(/non-empty string/);
  });

  it('rejects a non-hex source sha256', () => {
    const inp = baseInput();
    inp.source = { ...inp.source, sha256: 'zz' };
    expect(() => buildRemLifecycle(inp)).toThrow(/sha256 hex digest/);
  });

  it('rejects an event with a non-positive step', () => {
    const inp = baseInput();
    inp.events = [{ step: 0, kind: 'verify-fail', genuineVerifyFail: true }];
    expect(() => buildRemLifecycle(inp)).toThrow(/positive/);
  });

  it('rejects a config with negative solved count', () => {
    const inp = baseInput();
    inp.configs = [{ name: 'docOnly', solved: -1, costK: 100, note: 'x' }];
    expect(() => buildRemLifecycle(inp)).toThrow(/non-negative/);
  });

  it('rejects a config with non-positive cost', () => {
    const inp = baseInput();
    inp.configs = [{ name: 'docOnly', solved: 10, costK: 0, note: 'x' }];
    expect(() => buildRemLifecycle(inp)).toThrow(/positive/);
  });

  it('rejects duplicate lifecycle config names', () => {
    const inp = baseInput();
    inp.configs = [
      { name: 'docOnly', solved: 10, costK: 100, note: 'a' },
      { name: 'docOnly', solved: 12, costK: 90, note: 'b' },
    ];
    expect(() => buildRemLifecycle(inp)).toThrow(/duplicate config/);
  });

  it('rejects a config name outside the known set', () => {
    const inp = baseInput();
    inp.configs = [{ name: 'unknown', solved: 10, costK: 100, note: 'x' }];
    expect(() => buildRemLifecycle(inp)).toThrow(/config name/);
  });

  it('rejects solved count above task count', () => {
    const inp = baseInput();
    inp.configs = [{ name: 'docOnly', solved: 1000, costK: 100, note: 'x' }];
    expect(() => buildRemLifecycle(inp)).toThrow(/task count/);
  });

  it('rejects a recipient baseline outside [0,100]', () => {
    const inp = baseInput();
    inp.recipients = [{ model: 'x', baseline: 101, withMemory: 50 }];
    expect(() => buildRemLifecycle(inp)).toThrow(/baseline/);
  });

  it('rejects a recipient withMemory outside [0,100]', () => {
    const inp = baseInput();
    inp.recipients = [{ model: 'x', baseline: 50, withMemory: -1 }];
    expect(() => buildRemLifecycle(inp)).toThrow(/withMemory/);
  });

  it('rejects a misfit threshold outside (0,100)', () => {
    const inp = baseInput();
    (inp as { misfitBaselineThreshold: number }).misfitBaselineThreshold = 100;
    expect(() => buildRemLifecycle(inp)).toThrow(/misfitBaselineThreshold/);
  });

  it('rejects a non-positive task count', () => {
    const inp = baseInput();
    (inp as { taskCount: number }).taskCount = 0;
    expect(() => buildRemLifecycle(inp)).toThrow(/taskCount/);
  });

  it('rejects a non-positive raw token count', () => {
    const inp = baseInput();
    inp.scale = { rawTrajectoryTokens: 0, phaseDocTokens: 270 };
    expect(() => buildRemLifecycle(inp)).toThrow(/rawTrajectoryTokens/);
  });

  it('rejects a form with a non-string identifier', () => {
    const inp = baseInput();
    (inp.forms.phaseDoc.identifiers as unknown[])[0] = 42;
    expect(() => buildRemLifecycle(inp)).toThrow(/identifier/);
  });

  it('rejects a missing form', () => {
    const inp = baseInput();
    delete (inp.forms as unknown as Record<string, FormInput>).summary;
    expect(() => buildRemLifecycle(inp)).toThrow(/forms/);
  });
});

describe('rem-lifecycle build', () => {
  it('builds all three form coverages in the paper order', () => {
    const rec = buildRemLifecycle(baseInput());
    expect(rec.forms.phaseDoc.coverage).toBeGreaterThan(rec.forms.summary.coverage);
    expect(rec.forms.summary.coverage).toBeGreaterThan(rec.forms.rawTrajectory.coverage);
    expect(rec.verdict.formOrdering).toBe(true);
  });

  it('reports compression ratio above 100x', () => {
    const rec = buildRemLifecycle(baseInput());
    expect(rec.scale.compressionRatio).toBeGreaterThan(100);
    expect(rec.verdict.compressionVerified).toBe(true);
  });

  it('fires the gate at step 5 and evicts after one exposure', () => {
    const rec = buildRemLifecycle(baseInput());
    expect(rec.lifecycle.gateTriggerStep).toBe(5);
    expect(rec.lifecycle.exposures).toBe(1);
    expect(rec.lifecycle.evictedAfterStep).toBe(5);
  });

  it('reports recipient misfit on the two high-baseline models', () => {
    const rec = buildRemLifecycle(baseInput());
    expect(rec.misfit.recipients.filter((r) => r.misfit).map((r) => r.model)).toEqual(['opus48', 'gptHigh']);
    expect(rec.verdict.misfitObserved).toBe(true);
  });

  it('asserts lifecycle dominance when REM solves >= all and costs <= no-memory', () => {
    const rec = buildRemLifecycle(baseInput());
    expect(rec.verdict.lifecycleDominance).toBe(true);
    expect(rec.verdict.replicationVerified).toBe(true);
  });

  it('does not assert form ordering when the fixture is degraded', () => {
    const inp = baseInput();
    // Make raw trajectory the most-used form, breaking the paper ordering.
    inp.agentUsage = [];
    for (const f of FORMS) {
      const n = f === 'rawTrajectory' ? 100 : 10;
      inp.agentUsage.push(...inp.forms[f].identifiers.slice(0, n));
    }
    const rec = buildRemLifecycle(inp);
    expect(rec.verdict.formOrdering).toBe(false);
    expect(rec.verdict.replicationVerified).toBe(false);
  });

  it('does not assert lifecycle dominance when a cheaper config solves more', () => {
    const inp = baseInput();
    inp.configs = inp.configs.map((c) => c.name === 'immediateInject' ? { ...c, solved: 30, costK: 300 } : c);
    const rec = buildRemLifecycle(inp);
    expect(rec.verdict.lifecycleDominance).toBe(false);
    expect(rec.verdict.replicationVerified).toBe(false);
  });

  it('does not assert compression when the ratio is below 100', () => {
    const inp = baseInput();
    inp.scale = { rawTrajectoryTokens: 5000, phaseDocTokens: 270 };
    const rec = buildRemLifecycle(inp);
    expect(rec.verdict.compressionVerified).toBe(false);
  });

  it('does not assert misfit when no recipient degrades', () => {
    const inp = baseInput();
    inp.recipients = inp.recipients.map((r) => ({ ...r, withMemory: Math.max(r.withMemory, r.baseline) }));
    const rec = buildRemLifecycle(inp);
    expect(rec.verdict.misfitObserved).toBe(false);
    expect(rec.verdict.replicationVerified).toBe(false);
  });

  it('marks cross-benchmark and cost dimensions not-comparable', () => {
    const rec = buildRemLifecycle(baseInput());
    const nc = rec.dimensions.filter((d) => d.status === 'not-comparable').map((d) => d.name);
    expect(nc).toContain('oracle-vs-retrieved');
    expect(nc).toContain('cross-model resolution');
  });
});

describe('rem-lifecycle check and lines', () => {
  it('accepts a record rebuilt from its input', () => {
    const inp = baseInput();
    const rec = buildRemLifecycle(inp);
    expect(() => checkRemLifecycle(rec, inp)).not.toThrow();
  });

  it('refuses a record rebuilt from drifted inputs', () => {
    const inp = baseInput();
    const rec = buildRemLifecycle(inp);
    const drifted = { ...inp, taskCount: 100 };
    expect(() => checkRemLifecycle(rec, drifted)).toThrow(/drifted/);
  });

  it('refuses a schema mismatch between record and input', () => {
    const inp = baseInput();
    const rec = buildRemLifecycle(inp);
    expect(() => checkRemLifecycle({ ...rec, schema: 'x' }, inp)).toThrow(/schema mismatch/);
  });

  it('refuses a source sha mismatch between record and input', () => {
    const inp = baseInput();
    const rec = buildRemLifecycle(inp);
    expect(() => checkRemLifecycle(rec, { ...inp, source: { ...inp.source, sha256: 'a'.repeat(64) } })).toThrow(/sha256 mismatch/);
  });

  it('prints the metric, three verdicts, gate step and comparable dimensions', () => {
    const rec = buildRemLifecycle(baseInput());
    const lines = remLifecycleLines(rec);
    expect(lines).toContain(`metric: ${REM_LIFECYCLE_METRIC}`);
    expect(lines.some((l) => l.startsWith('form ordering:'))).toBe(true);
    expect(lines.some((l) => l.startsWith('lifecycle dominance:'))).toBe(true);
    expect(lines.some((l) => l.startsWith('misfit observed:'))).toBe(true);
    expect(lines.some((l) => l.includes('gate trigger step: 5'))).toBe(true);
    expect(lines.some((l) => l.startsWith('comparable:'))).toBe(true);
    expect(lines.some((l) => l.startsWith('not-comparable:'))).toBe(true);
  });

  it('smokes over the real fixture: replication verified and 99-task scale', () => {
    const inp = baseInput();
    const rec = buildRemLifecycle(inp);
    expect(rec.schema).toBe(REM_LIFECYCLE_SCHEMA);
    expect(rec.taskCount).toBe(99);
    expect(rec.verdict.replicationVerified).toBe(true);
    expect(LIFECYCLE_CONFIGS).toContain('remGatedEvict');
    expect(() => checkRemLifecycle(rec, inp)).not.toThrow();
  });
});

describe('rem-lifecycle boundary branches (coverage)', () => {
  it('rejects a non-finite numeric field', () => {
    const inp = baseInput();
    (inp as { taskCount: number }).taskCount = Number.POSITIVE_INFINITY;
    expect(() => buildRemLifecycle(inp)).toThrow(/finite number/);
  });

  it('rejects a non-integer config solved count', () => {
    const inp = baseInput();
    inp.configs = [{ name: 'docOnly', solved: 2.5, costK: 100, note: 'x' }];
    expect(() => buildRemLifecycle(inp)).toThrow(/integer/);
  });

  it('rejects a non-array identifier list', () => {
    const inp = baseInput();
    (inp.forms.phaseDoc as unknown as { identifiers: unknown }).identifiers = 'not-an-array';
    expect(() => buildRemLifecycle(inp)).toThrow(/must be an array/);
  });

  it('rejects an event with an empty kind', () => {
    const inp = baseInput();
    inp.events = [{ step: 1, kind: '', genuineVerifyFail: true }];
    expect(() => buildRemLifecycle(inp)).toThrow(/event.kind/);
  });

  it('rejects an event with a non-boolean struggle flag', () => {
    const inp = baseInput();
    inp.events = [{ step: 1, kind: 'verify-fail', genuineVerifyFail: 'yes' as unknown as boolean }];
    expect(() => buildRemLifecycle(inp)).toThrow(/genuineVerifyFail must be boolean/);
  });

  it('rejects a negative no-memory solved count', () => {
    const inp = baseInput();
    inp.noMemory = { solved: -1, costK: 452 };
    expect(() => buildRemLifecycle(inp)).toThrow(/noMemory.solved out of range/);
  });

  it('rejects a non-positive no-memory cost', () => {
    const inp = baseInput();
    inp.noMemory = { solved: 25, costK: 0 };
    expect(() => buildRemLifecycle(inp)).toThrow(/noMemory.costK must be positive/);
  });

  it('reports detailNeverInjected when no genuine failure occurs', () => {
    const inp = baseInput();
    inp.events = [{ step: 2, kind: 'test-file-edit', genuineVerifyFail: false }];
    const rec = buildRemLifecycle(inp);
    expect(rec.lifecycle.gateTriggerStep).toBeNull();
    expect(rec.lifecycle.exposures).toBe(0);
    expect(rec.lifecycle.evictedAfterStep).toBeNull();
    expect(rec.lifecycle.detailNeverInjected).toBe(true);
  });

  it('check refuses a non-hex digest on a hand-built record', () => {
    const inp = baseInput();
    const rec = buildRemLifecycle(inp);
    const badHash = 'g'.repeat(64);
    const badRec = { ...rec, source: { ...rec.source, sha256: badHash } };
    const badInp = { ...inp, source: { ...inp.source, sha256: badHash } };
    expect(() => checkRemLifecycle(badRec, badInp)).toThrow(/sha256 hex digest/);
  });
});
