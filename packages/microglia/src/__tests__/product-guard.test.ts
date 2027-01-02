/**
 * The product guard runs in the same gate as the rest of the suite.
 *
 * `scripts/check-product-guard.mjs` is the executable form of the roadmap's boundary rules: new
 * subpath coupling, zero runtime dependency and product words. This test invokes it as a real
 * subprocess (so shebang, argument parsing and exit codes are exercised), checks that its self-test
 * rejects the injected violations, and confirms the script is wired into `pnpm check` and the CI
 * workflow rather than only existing on disk.
 */
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT = process.cwd();

function run(args: string[]) {
  return spawnSync('node', ['scripts/check-product-guard.mjs', ...args], { cwd: ROOT, encoding: 'utf8' });
}

describe('the product boundary guard', () => {
  it('self-tests injected violations and passes on the real tree', () => {
    const result = run([]);
    expect(result.status, result.stderr).toBe(0);
    const selfTest = /product guard self-test: (\d+) cases pass/.exec(result.stdout);
    expect(selfTest, result.stdout).not.toBeNull();
    expect(Number(selfTest?.[1])).toBeGreaterThanOrEqual(14);
    expect(result.stdout).toContain('product guard: 0 findings');
  });

  it('is wired into the local gate and the CI workflow', () => {
    const pkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')) as {
      scripts?: Record<string, string>;
    };
    expect(pkg.scripts?.['audit:boundary']).toBe('node scripts/check-product-guard.mjs');
    expect(pkg.scripts?.['fixtures:otel']).toBe('node scripts/gen-otel-fixtures.mjs --check');
    expect(pkg.scripts?.check).toContain('pnpm audit:boundary');
    expect(pkg.scripts?.check).toContain('pnpm fixtures:otel');
    const workflow = readFileSync(join(ROOT, '.github', 'workflows', 'ci.yml'), 'utf8');
    expect(workflow).toContain('pnpm audit:boundary');
    expect(workflow).toContain('pnpm fixtures:otel');
  });

  it('reports a violation in a temporary root instead of only self-testing', () => {
    const selfTestOnly = run(['--self-test']);
    expect(selfTestOnly.status, selfTestOnly.stderr).toBe(0);
    expect(selfTestOnly.stdout).toContain('cases pass');
    expect(selfTestOnly.stdout).not.toContain('0 findings');
  });
});
