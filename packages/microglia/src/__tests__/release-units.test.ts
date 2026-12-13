/**
 * Three publish units, one namespace, and the three readers that must agree about it.
 *
 * The migration this test locks was structural: six packages (`core`, `protocol`, `sql`, `eval`,
 * `node`, `browser`) became two (`@agentix-e/microglia`, `@agentix-e/microglia-server`), and every
 * import specifier in the repository was rewritten. A migration like that fails in three silent ways,
 * and each one is a check below:
 *
 *   1. the manifest lists a subpath that no longer resolves — the test suite passes because vitest
 *      resolves through an alias, and the consumer finds out at install time;
 *   2. `tsc` resolves through `paths` while the bundler resolves through `exports`, so the two drift
 *      and only one of them is ever exercised in CI;
 *   3. a package quietly acquires a runtime dependency, which is the one promise ("install one
 *      package, run anywhere") the SDK exists to keep.
 *
 * The three readers are `packages/<unit>/package.json` (what npm publishes), `tsconfig.base.json`
 * (what the compiler sees), and `vitest.config.ts` (what the tests see). This test reads all three
 * from disk and fails when they disagree about a single subpath.
 */
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const SRC = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const REPO = resolve(SRC, '..', '..', '..');
const SDK = 'packages/microglia';
const SERVER = 'packages/server';

const manifestOf = (dir: string): Record<string, unknown> =>
  JSON.parse(readFileSync(join(REPO, dir, 'package.json'), 'utf8')) as Record<string, unknown>;

const sdk = manifestOf(SDK);
const server = manifestOf(SERVER);

const exportsOf = (manifest: Record<string, unknown>): Record<string, Record<string, string>> =>
  manifest.exports as Record<string, Record<string, string>>;

/** `./dist/protocol/index.js` and its source twin `packages/microglia/src/protocol/index.ts`. */
function sourceTwin(unit: string, target: string): string {
  const relative = target.replace(/^\.\/dist\//, '').replace(/\.js$/, '.ts');
  return join(unit, 'src', relative);
}

/** The alias table in `vitest.config.ts`, read as data rather than imported (it is a config, not a module). */
function aliases(): { find: string; replacement: string }[] {
  const text = readFileSync(join(REPO, 'vitest.config.ts'), 'utf8');
  return [...text.matchAll(/\{\s*find:\s*'([^']+)',\s*replacement:\s*here\('([^']+)'\)\s*\}/g)].map(
    (match) => ({ find: (match[1] as string), replacement: (match[2] as string) }),
  );
}

const paths = (JSON.parse(readFileSync(join(REPO, 'tsconfig.base.json'), 'utf8')) as {
  compilerOptions: { paths: Record<string, string[]> };
}).compilerOptions.paths;

describe('the three publish units', () => {
  it('is a workspace of exactly two packages, named for their roles', () => {
    const names = readdirSync(join(REPO, 'packages'))
      .filter((entry) => statSync(join(REPO, 'packages', entry)).isDirectory())
      .filter((entry) => {
        try {
          return statSync(join(REPO, 'packages', entry, 'package.json')).isFile();
        } catch {
          return false;
        }
      })
      .map((entry) => manifestOf(join('packages', entry)).name)
      .sort();
    expect(names).toEqual(['@agentix-e/microglia', '@agentix-e/microglia-server']);
  });

  it('gives the SDK no runtime dependency at all', () => {
    expect(sdk.dependencies).toEqual({});
    expect(sdk.peerDependencies).toBeUndefined();
    expect(sdk.sideEffects).toBe(false);
    expect(sdk.files).toEqual(['dist']);
  });

  it('gives the server the SDK and nothing but a router', () => {
    expect(Object.keys(server.dependencies as object).sort()).toEqual([
      '@agentix-e/microglia',
      '@hono/node-server',
      'hono',
    ]);
    expect(server.sideEffects).toBe(false);
  });

  it('has exactly one internal publish edge, and it points from the server to the SDK', () => {
    const edges: string[] = [];
    for (const unit of [SDK, SERVER]) {
      const manifest = manifestOf(unit);
      for (const name of Object.keys((manifest.dependencies as object | undefined) ?? {})) {
        if (name.startsWith('@agentix-e/')) edges.push(`${unit} -> ${name}`);
      }
    }
    expect(edges).toEqual(['packages/server -> @agentix-e/microglia']);
  });
});

describe('the SDK subpath surface', () => {
  const surface = exportsOf(sdk);

  it('publishes eleven entries: ten business subpaths and the package root', () => {
    expect(Object.keys(surface)).toEqual([
      '.',
      './protocol',
      './capture',
      './apply',
      './distill',
      './memory',
      './memory/node',
      './transport',
      './browser',
      './eval',
      './sql',
    ]);
    expect(Object.keys(surface).filter((key) => key !== '.')).toHaveLength(10);
  });

  it('orders every entry as types first and default last', () => {
    for (const [name, entry] of Object.entries(surface)) {
      expect(Object.keys(entry), name).toEqual(['types', 'default']);
    }
  });

  it('points every entry at a source file that exists', () => {
    for (const [name, entry] of Object.entries(surface)) {
      const declared = join(SDK, 'src', String(entry.types).replace(/^\.\/dist\//, '').replace(/\.d\.ts$/, '.ts'));
      expect(statSync(join(REPO, declared)).isFile(), name).toBe(true);
      expect(sourceTwin(SDK, String(entry.default)), `${name} default and types`).toBe(declared);
      expect(statSync(join(REPO, declared)).isFile(), name).toBe(true);
    }
  });

  it('keeps the compiler and the test runner reading the same table', () => {
    const table = aliases();
    for (const [name, entry] of Object.entries(surface)) {
      const twin = sourceTwin(SDK, String(entry.default));
      const specifier = name === '.' ? '@agentix-e/microglia' : `@agentix-e/microglia${name.slice(1)}`;
      expect(paths[specifier], `tsconfig paths for ${specifier}`).toEqual([twin]);
      const alias = table.find((candidate) => candidate.find === specifier);
      expect(alias, `vitest alias for ${specifier}`).toBeDefined();
      expect(alias?.replacement, `vitest alias for ${specifier}`).toBe(`./${twin}`);
    }
  });

  it('names the server entries the same way in all three readers', () => {
    const surfaceOfServer = exportsOf(server);
    expect(Object.keys(surfaceOfServer)).toEqual(['.', './stores']);
    for (const [name, entry] of Object.entries(surfaceOfServer)) {
      const twin = sourceTwin(SERVER, String(entry.default));
      const specifier = name === '.' ? '@agentix-e/microglia-server' : '@agentix-e/microglia-server/stores';
      expect(paths[specifier], `tsconfig paths for ${specifier}`).toEqual([twin]);
      const alias = aliases().find((candidate) => candidate.find === specifier);
      expect(alias?.replacement, `vitest alias for ${specifier}`).toBe(`./${twin}`);
    }
  });
});
