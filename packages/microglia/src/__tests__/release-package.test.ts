/**
 * The published artifact, held to the release contract as data.
 *
 * `scripts/release-check.mjs` is the executable gate (it packs, reads the archives back and
 * imports the SDK from a clean consumer directory). This suite pins the parts a reader of the
 * repository can verify without a pack: the licence and landing documents that must ship beside
 * the code, the manifest fields a registry and a consumer read, and the guards on the one
 * workflow that is allowed to publish.
 */
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const SRC = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const REPO = resolve(SRC, '..', '..', '..');
const UNITS = [
  { dir: 'packages/microglia', name: '@agentix-e/microglia' },
  { dir: 'packages/ui', name: '@agentix-e/microglia-ui' },
  { dir: 'packages/server', name: '@agentix-e/microglia-server' },
] as const;

const read = (path: string): string => readFileSync(join(REPO, path), 'utf8');
/** Only the fields these tests read; the manifests carry more. */
interface PublishManifest {
  name: string;
  version: string;
  license: string;
  files: string[];
  engines: { node: string };
  repository: { type: string; url: string; directory: string };
  homepage: string;
  bugs: { url: string };
  publishConfig: { access: string };
}

const manifestOf = (dir: string): PublishManifest =>
  JSON.parse(read(`${dir}/package.json`)) as PublishManifest;

describe('the release documents', () => {
  it('ships one MIT licence, identical at the root and in every publish unit', () => {
    const root = read('LICENSE');
    expect(root).toMatch(/^MIT License/);
    expect(root).toContain('Copyright (c) 2026 Lambertyan');
    for (const unit of UNITS) {
      expect(read(`${unit.dir}/LICENSE`), unit.dir).toBe(root);
    }
  });

  it('ships a package README that names its package, its install and its Node floor', () => {
    for (const unit of UNITS) {
      const readme = read(`${unit.dir}/README.md`);
      expect(readme).toContain(`# ${unit.name}`);
      expect(readme).toContain(`npm install ${unit.name}`);
      expect(readme).toContain('20.11');
      expect(readme).toContain('MIT');
      expect(readme).toContain('https://github.com/AgentiX-E/microglia');
    }
  });

  it('keeps the 0.3.0 release notes with the package claims the host depends on', () => {
    const notes = read('CHANGELOG.md');
    expect(notes).toContain('## 0.3.0');
    expect(notes).toContain('Stable structural host surface');
    expect(notes).toContain('engines.node >=20.11.0');
    expect(notes).toContain('No npm package has been published at this commit');
  });

  it('declares the corroboration arithmetic and the Node range on the npm landing page', () => {
    const readme = read('packages/microglia/README.md');
    expect(readme).toContain('8th distinct');
    expect(readme).toContain('17th');
    expect(readme).toContain('taskId ?? run:${runId}');
    expect(readme).toContain('reasonCodes');
    expect(readme).toContain('Node 20.11 or newer');
  });
});

describe('the publishable manifests', () => {
  it('carries the repository directory, the canonical pages and public access on every unit', () => {
    const versions = new Set<string>();
    for (const unit of UNITS) {
      const manifest = manifestOf(unit.dir);
      versions.add(manifest.version);
      expect(manifest.repository).toEqual({
        type: 'git',
        url: 'git+https://github.com/AgentiX-E/microglia.git',
        directory: unit.dir,
      });
      expect(manifest.homepage).toBe('https://github.com/AgentiX-E/microglia#readme');
      expect(manifest.bugs).toEqual({ url: 'https://github.com/AgentiX-E/microglia/issues' });
      expect(manifest.publishConfig).toEqual({ access: 'public' });
      expect(manifest.license).toBe('MIT');
      expect(manifest.engines.node).toBe('>=20.11.0');
    }
    expect([...versions]).toEqual(['0.3.0']);
  });

  it('leaves build-info out of the tarball on every unit', () => {
    for (const unit of UNITS) {
      const files = manifestOf(unit.dir).files as string[];
      expect(files).toContain('dist');
      expect(files.some((entry) => entry.includes('tsbuildinfo'))).toBe(true);
    }
  });

  it('wires the release contract into the scripts and the check chain', () => {
    const root = JSON.parse(read('package.json')) as { scripts: Record<string, string> };
    expect(root.scripts['release:check']).toBe('node scripts/release-check.mjs');
    expect(root.scripts.check.endsWith('&& pnpm release:check')).toBe(true);
    expect(read('scripts/release-check.mjs')).toContain('selfTest');
  });
});

describe('the release workflow', () => {
  const workflow = read('.github/workflows/release.yml');

  it('defaults to a dry run and has no push trigger that could publish on a merge', () => {
    expect(workflow).toContain('workflow_dispatch:');
    expect(workflow).not.toMatch(/^\s{2}push:/m);
    expect(workflow).toContain("default: 'true'");
    expect(workflow).toContain("options:\n          - 'true'\n          - 'false'");
  });

  it('publishes only behind both the boolean and the typed confirmation', () => {
    expect(workflow).toContain("if: ${{ inputs.dry_run == 'false' && inputs.confirm == 'publish-0.3.0' }}");
    expect(workflow).toContain('if [ "$DRY_RUN" != "false" ] || [ "$CONFIRM" != "publish-0.3.0" ]');
    expect(workflow).toContain('name: publish (confirmed only)');
  });

  it('authenticates with the org secret only inside the publish job and never echoes it', () => {
    expect(workflow).toContain('NODE_AUTH_TOKEN: ${{ secrets.NPM_TOKEN }}');
    expect(workflow).not.toMatch(/echo[^\n]*NPM_TOKEN/);
    expect(workflow).toContain('id-token: write');
    expect(workflow).not.toContain('continue-on-error');
  });

  it('packs with pnpm (which rewrites workspace ranges) and checks the contract before packing', () => {
    expect(workflow).toContain('node scripts/release-check.mjs --self-test');
    expect(workflow).toContain('pnpm release:check');
    expect(workflow).toContain('npm publish "./$tarball" --dry-run --access public');
    expect(workflow).toContain('pnpm pack --pack-destination');
  });

  it('requires a green ci run on the same commit before packing', () => {
    expect(workflow).toContain("The commit's ci workflow is green");
    expect(workflow).toContain('workflows/ci.yml/runs?head_sha=${sha}');
    expect(workflow).toContain('refusing to pack a release');
  });

  it('publishes the three units at one version without a dependency order', () => {
    expect(workflow).toContain('name: Publish all three tarballs with one version');
    expect(workflow).toContain('tarballs disagree on version');
    expect(workflow).not.toContain('for unit in agentix-e-microglia agentix-e-microglia-ui agentix-e-microglia-server; do');
    expect(workflow).toContain('npm publish "./$tarball" --access public --provenance &');
    expect(workflow).toContain('wait "$pid" || status=1');
  });
});
