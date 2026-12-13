/**
 * R293 experiment C: is "one SDK package with subpath exports" measurable on the real tree?
 *
 * Three questions, each answered by running something rather than by asserting it:
 *   1. Does importing one layer cost less than importing the barrel? — esbuild bundles each entry
 *      from the real sources and reports minified bytes.
 *   2. Does any layer's closure reach a native module, a server framework or a UI runtime? — a
 *      closure walk over relative imports, the same shape Cortex's `tools/entry-guard.mjs` uses.
 *   3. How many publish-level edges does the tree have today? — read from the six real manifests.
 *
 * Run: node lab.mjs [--json]
 */
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as esbuild from 'esbuild';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const PKG_DIR = join(ROOT, 'packages');

// The repository audit forbids `console.log` in tracked code: a library that logs is a library that
// writes to a host's stdout. Scripts print through an explicit writer instead.
const print = (line = '') => process.stdout.write(`${line}\n`);
// A reader that closes early (`| head`) is not a failure of the experiment.
process.stdout.on('error', (error) => {
  if (error.code !== 'EPIPE') throw error;
});

const ENTRIES = {
  'core barrel (.)': 'packages/microglia/src/index.ts',
  '/protocol': 'packages/microglia/src/protocol/index.ts',
  '/apply (pack)': 'packages/microglia/src/apply/pack.ts',
  '/memory': 'packages/microglia/src/memory/index.ts',
  '/transport': 'packages/microglia/src/transport/index.ts',
};

const FORBIDDEN = [
  'node:fs',
  'node:http',
  'node:net',
  'node:child_process',
  'better-sqlite3',
  'pg',
  'hono',
  '@hono/node-server',
  'react',
  'react-dom',
];

async function bundleSizes() {
  const out = {};
  for (const [name, entry] of Object.entries(ENTRIES)) {
    const result = await esbuild.build({
      entryPoints: [join(ROOT, entry)],
      bundle: true,
      minify: true,
      format: 'esm',
      write: false,
      treeShaking: true,
      logLevel: 'silent',
      external: ['node:*'],
    });
    out[name] = { entry, bytes: result.outputFiles[0].contents.length };
  }
  const barrel = out['core barrel (.)'].bytes;
  for (const key of Object.keys(out)) {
    out[key].shareOfBarrel = Number((out[key].bytes / barrel).toFixed(4));
    out[key].savedVsBarrel = Number((1 - out[key].bytes / barrel).toFixed(4));
  }
  return out;
}

function walk(dir, acc = []) {
  for (const name of readdirSync(dir)) {
    if (name === '__tests__' || name === 'node_modules') continue;
    const path = join(dir, name);
    if (statSync(path).isDirectory()) walk(path, acc);
    else if (path.endsWith('.ts') && !path.endsWith('.test.ts')) acc.push(path);
  }
  return acc;
}

const SPECIFIER = [
  /(?:^|\n)\s*import\s+(?:[^'";\n]*?\s+from\s+)?['"]([^'"]+)['"]/g,
  /(?:^|\n)\s*export\s+(?:\*|\{[^}]*\})\s*(?:as\s+\w+\s*)?from\s+['"]([^'"]+)['"]/g,
];
const stripComments = (text) =>
  text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');

function closure(entry) {
  const seen = new Set();
  const forbidden = new Set();
  const bare = new Set();
  const stack = [resolve(entry)];
  while (stack.length) {
    const file = stack.pop();
    if (seen.has(file)) continue;
    seen.add(file);
    let text;
    try {
      text = readFileSync(file, 'utf8');
    } catch {
      continue;
    }
    const sources = SPECIFIER.flatMap((pattern) => [...stripComments(text).matchAll(pattern)].map((m) => m[1]));
    for (const spec of sources) {
      if (spec.startsWith('.')) {
        const base = resolve(dirname(file), spec.replace(/\.js$/, ''));
        for (const candidate of [`${base}.ts`, join(base, 'index.ts')]) {
          try {
            if (statSync(candidate).isFile()) stack.push(candidate);
          } catch {
            /* not a file */
          }
        }
      } else if (FORBIDDEN.some((f) => spec === f || spec.startsWith(`${f}/`))) {
        forbidden.add(spec);
      } else if (!spec.startsWith('node:')) {
        bare.add(spec);
      }
    }
  }
  return { files: seen.size, forbidden: [...forbidden].sort(), bare: [...bare].sort() };
}

function workspaceGraph() {
  const packages = readdirSync(PKG_DIR)
    .filter((n) => statSync(join(PKG_DIR, n)).isDirectory())
    .map((n) => {
      const manifest = JSON.parse(readFileSync(join(PKG_DIR, n, 'package.json'), 'utf8'));
      return { dir: n, manifest };
    });
  const edges = [];
  for (const { manifest } of packages) {
    for (const dep of Object.keys(manifest.dependencies ?? {})) {
      if (dep.startsWith('@agentix-e/microglia')) edges.push({ from: manifest.name, to: dep });
    }
  }
  return {
    packages: packages.map((p) => ({
      name: p.manifest.name,
      version: p.manifest.version,
      type: p.manifest.type,
      sideEffects: p.manifest.sideEffects,
      exports: Object.keys(p.manifest.exports ?? {}),
      exportsOrder: Object.entries(p.manifest.exports ?? {}).map(([k, v]) => ({
        subpath: k,
        order: typeof v === 'object' ? Object.keys(v) : ['string'],
      })),
      hardRuntimeDeps: Object.keys(p.manifest.dependencies ?? {}).filter(
        (d) => !d.startsWith('@agentix-e/'),
      ),
    })),
    edges,
  };
}

const bundles = await bundleSizes();
const guard = {};
for (const [name, entry] of Object.entries(ENTRIES)) {
  guard[name] = closure(join(ROOT, entry));
}
const graph = workspaceGraph();

const report = {
  schema: 'microglia/packaging-lab@1',
  node: process.version,
  bundles,
  closureWalk: guard,
  graph,
  invariants: {
    noForbiddenReachable: Object.values(guard).every((g) => g.forbidden.length === 0),
    barrelIsLargest: Object.entries(bundles).every(([k, v]) => k === 'core barrel (.)' || v.bytes <= bundles['core barrel (.)'].bytes),
    typesFirstDefaultLast: graph.packages.every((p) =>
      p.exportsOrder.every((e) => e.subpath === './package.json' || (e.order[0] === 'types' && e.order[e.order.length - 1] === 'default')),
    ),
    sideEffectsFalse: graph.packages.every((p) => p.sideEffects === false),
    sdkHasNoHardRuntimeDeps: (graph.packages.find((p) => p.name === '@agentix-e/microglia') ?? {}).hardRuntimeDeps?.length === 0,
  },
};

if (process.argv.includes('--json')) {
  process.stdout.write(JSON.stringify(report, null, 2) + '\n');
} else {
  print('bundles (minified ESM, node:* external):');
  for (const [k, v] of Object.entries(bundles)) {
    print(`  ${k.padEnd(20)} ${String(v.bytes).padStart(7)} B  ${v.shareOfBarrel}x barrel`);
  }
  print('closure walk:');
  for (const [k, v] of Object.entries(guard)) {
    print(`  ${k.padEnd(20)} files=${String(v.files).padStart(3)}  forbidden=${JSON.stringify(v.forbidden)}  bare=${JSON.stringify(v.bare)}`);
  }
  print(`workspace: ${graph.packages.length} packages, ${graph.edges.length} internal edges`);
  print(`invariants: ${JSON.stringify(report.invariants)}`);
}
