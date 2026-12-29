/**
 * R474 — the dependency direction the host lane depends on, asserted rather than remembered.
 *
 * The evaluation fixture belongs to microglia: it imports the **published** `@agentix-e/nl2charts-ai`
 * package from the registry and resolves `@agentix-e/microglia` from the workspace, so a measurement
 * never waits for a microglia publish. The product packages stay free of any host dependency, the
 * three publish units share one version, and the release workflow publishes them concurrently
 * instead of in a dependency order. Each of those is a sentence; this file makes it a failure.
 */
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT = process.cwd();
const UNITS = ['microglia', 'ui', 'server'] as const;

function manifest(path: string): Record<string, unknown> {
  return JSON.parse(readFileSync(join(ROOT, path), 'utf8')) as Record<string, unknown>;
}

function workflows(): string {
  return readdirSync(join(ROOT, '.github', 'workflows'))
    .filter((name) => name.endsWith('.yml') || name.endsWith('.yaml'))
    .map((name) => readFileSync(join(ROOT, '.github', 'workflows', name), 'utf8'))
    .join('\n');
}

describe('the host lane resolves its two sides the right way round', () => {
  it('imports the published host package and the workspace microglia package', () => {
    const root = manifest('package.json');
    const dev = root['devDependencies'] as Record<string, string>;
    expect(dev['@agentix-e/nl2charts-ai']).toMatch(/^\d+\.\d+\.\d+$/);
    expect(dev['@agentix-e/microglia']).toBe('workspace:*');
  });

  it('keeps every product package free of the host package', () => {
    for (const unit of UNITS) {
      const pkg = manifest(`packages/${unit}/package.json`);
      const dependencies = (pkg['dependencies'] ?? {}) as Record<string, string>;
      const peers = (pkg['peerDependencies'] ?? {}) as Record<string, string>;
      expect(Object.keys(dependencies).some((name) => name.includes('nl2charts')), unit).toBe(false);
      expect(Object.keys(peers).some((name) => name.includes('nl2charts')), unit).toBe(false);
    }
  });

  it('never clones the host repository from a microglia workflow', () => {
    expect(workflows()).not.toContain('AgentiX-E/nl2charts');
  });

  it('runs the host lane seam check in CI', () => {
    expect(workflows()).toContain('pnpm eval:nl2charts-host-lane -- --check');
  });
});

describe('the three publish units ship as one version, concurrently', () => {
  it('gives every unit the same version', () => {
    const versions = new Set(
      UNITS.map((unit) => (manifest(`packages/${unit}/package.json`) as { version?: string }).version),
    );
    expect(versions.size).toBe(1);
    expect([...versions][0]).toBe('0.3.0');
  });

  it('publishes every tarball at one version with no ordering dependency', () => {
    const release = readFileSync(join(ROOT, '.github', 'workflows', 'release.yml'), 'utf8');
    expect(release).toContain('Publish all three tarballs with one version');
    expect(release).toContain('tarballs disagree on version');
    expect(release).toContain('wait "$pid"');
    expect(release).not.toMatch(/dependency order/i);
    expect(release).not.toMatch(/for unit in agentix-e-microglia /);
  });
});
