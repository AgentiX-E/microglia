import { execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * The store-identity guard, run as a process.
 *
 * The script asserts that both memory arms rebuilt their learn half from the same pinned list, and measures
 * whether the two stores came out identical. It lives outside the workflow because its first version did
 * not: an inline block read `tau2.pin` while the driver writes `learning.pin`, and host-arms run
 * 49234771632 failed after paying for 120 episodes — on a grid whose arms were both pinned and valid.
 *
 * These three cases are the difference between a guard and a guard that has been run: the pin's own path,
 * an arm that ran its learn half, and two arms that rebuilt from different lists.
 */

const SCRIPT = 'scripts/check-arm-store.py';

type Arm = { pin?: { source: string; failures: number }; items: readonly string[] };

function armAt(dir: string, name: string, arm: Arm): void {
  mkdirSync(join(dir, name), { recursive: true });
  const tau2: Record<string, unknown> = {
    storeItems: { items: arm.items.map((statement, index) => ({ id: `k_${String(index)}`, statement })) },
    learning: arm.pin === undefined ? { rows: 74, distilled: 3 } : { rows: 74, pin: arm.pin },
  };
  writeFileSync(join(dir, name, 'poc-l4.json'), JSON.stringify({ id: 'poc-l4', metrics: { pass4: 0.5 }, tau2 }));
}

function run(arms: string, pin: string): { code: number; out: string } {
  try {
    const out = execFileSync('python3', [SCRIPT, arms, pin], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
    return { code: 0, out };
  } catch (error) {
    const failed = error as { status?: number; stdout?: string; stderr?: string };
    return { code: failed.status ?? -1, out: `${failed.stdout ?? ''}${failed.stderr ?? ''}` };
  }
}

const PIN = { source: 'R92 (run 43414049093): 15 of 74', failures: 15 };

describe('the store-identity guard', () => {
  it('reads the pin where the driver writes it, and reports what the two stores hold', () => {
    const dir = mkdtempSync(join(tmpdir(), 'arm-store-'));
    armAt(dir, 'held', { pin: PIN, items: ['one', 'two'] });
    armAt(dir, 'memory', { pin: PIN, items: ['one', 'three'] });
    const { code, out } = run(dir, 'eval/pins/r92-retail.json');
    expect(code).toBe(0);
    expect(out).toContain('15 failure(s) taught both arms');
    // The measurement, not a verdict: the stores differ and the dispatch is still readable.
    expect(out).toContain('identical=False, shared statements=1');
    expect(out).toContain('only on memory: three');
  });

  it('refuses an arm that ran its learn half instead of rebuilding from the pin', () => {
    const dir = mkdtempSync(join(tmpdir(), 'arm-store-'));
    armAt(dir, 'held', { items: ['one'] });
    armAt(dir, 'memory', { pin: PIN, items: ['one'] });
    const { code, out } = run(dir, 'eval/pins/r92-retail.json');
    expect(code).toBe(1);
    expect(out).toContain('the held arm carries no pin');
  });

  it('refuses two arms whose pins name different lists', () => {
    const dir = mkdtempSync(join(tmpdir(), 'arm-store-'));
    armAt(dir, 'held', { pin: PIN, items: ['one'] });
    armAt(dir, 'memory', { pin: { ...PIN, failures: 14 }, items: ['one'] });
    const { code, out } = run(dir, 'eval/pins/r92-retail.json');
    expect(code).toBe(1);
    expect(out).toContain('rebuilt from different lists');
  });

  it('refuses an arm whose store is empty, which would read as a selection effect', () => {
    const dir = mkdtempSync(join(tmpdir(), 'arm-store-'));
    armAt(dir, 'held', { pin: PIN, items: [] });
    armAt(dir, 'memory', { pin: PIN, items: ['one'] });
    const { code, out } = run(dir, 'eval/pins/r92-retail.json');
    expect(code).toBe(1);
    expect(out).toContain('served an empty store');
  });
});
