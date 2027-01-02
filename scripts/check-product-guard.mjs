#!/usr/bin/env node
/**
 * The product boundary guard.
 *
 * Three promises the product roadmap makes about the code a host ships are cheap to state and
 * expensive to discover broken in a consumer:
 *
 *  1. **Coupling.** The six planned subpaths (`./ingest`, `./factory`, `./annotate`, `./grader`,
 *     `./runner`, `./analytics`) each depend on a named, shorter list of layers; `./grader` never
 *     imports a model SDK; `./control-plane` never imports a new subpath; and no product module
 *     imports `./eval`. The layer a subpath may reach is data below, so the day a subpath lands in
 *     violation is the day the build says which import did it.
 *  2. **Zero runtime dependency.** `@agentix-e/microglia` declares no runtime dependency, and no
 *     package gains an external runtime dependency outside the exact allowlist the server already
 *     has (`hono`, `@hono/node-server`). New subpaths may not import an external package at all.
 *  3. **Product words.** New subpath sources, the assembly guides and the generic example host name
 *     no competitor or host product. A generic module that mentions one product has stopped being
 *     generic, and no import graph would notice.
 *
 * The directories do not exist yet on the day this guard lands. The guard therefore reports how
 * many of them it found, scans every other product module for the `./eval` edge, and proves with
 * `--self-test` that each violation it exists to catch turns it red. A guard that has never failed
 * is indistinguishable from a guard that cannot fail.
 *
 * Usage:
 *   node scripts/check-product-guard.mjs
 *   node scripts/check-product-guard.mjs --self-test
 */
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');

const NEW_SUBPATHS = ['ingest', 'factory', 'annotate', 'grader', 'runner', 'analytics'];
const ALLOWED_DEPENDENCIES = {
  ingest: ['protocol'],
  factory: ['protocol', 'store'],
  annotate: ['protocol', 'factory', 'grader'],
  grader: ['protocol', 'transport'],
  runner: ['protocol', 'factory', 'grader'],
  analytics: ['protocol'],
};
const MODEL_SDK_PREFIXES = [
  '@anthropic-ai/',
  '@google/',
  '@zhipuai/',
  '@aws-sdk/',
  '@mistralai/',
  '@huggingface/',
  'openai',
  'zhipuai',
  'deepseek',
  'cohere-ai',
  'ollama',
  'groq-sdk',
];
const EXTERNAL_DEPENDENCY_ALLOWLIST = {
  'packages/server/package.json': ['hono', '@hono/node-server'],
};
const PRODUCT_WORDS = [
  'mem0',
  'zep',
  'letta',
  'memgpt',
  'cognee',
  'graphiti',
  'langchain',
  'llamaindex',
  'langgraph',
  'langmem',
  'langsmith',
  'langfuse',
  'arize',
  'braintrust',
  'crewai',
  'autogen',
  'dspy',
  'openai',
  'anthropic',
  'deepseek',
  'zhipu',
  'qwen',
  'gemini',
  'mistral',
  'cohere',
  'ollama',
  'huggingface',
  'pinecone',
  'weaviate',
  'chroma',
  'qdrant',
  'milvus',
  'pgvector',
  'cortex',
  'nl2charts',
  'nl2sql',
  'text2sql',
  'text2charts',
  'data2charts',
];
const PRODUCT_WORD_PATTERN = new RegExp(`\\b(?:${PRODUCT_WORDS.join('|')})\\b`, 'gi');

function isDirectory(path) {
  try {
    return statSync(path).isDirectory();
  } catch {
    return false;
  }
}

function isFile(path) {
  try {
    return statSync(path).isFile();
  } catch {
    return false;
  }
}

function toPosix(path) {
  return path.split(sep).join('/');
}

function walkFiles(dir, options) {
  if (!isDirectory(dir)) return [];
  const out = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === 'node_modules' || entry.name === 'dist' || entry.name === '.git') continue;
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      if (options.skipDirectories?.includes(entry.name)) continue;
      out.push(...walkFiles(full, options));
    } else if (options.accept(entry.name)) {
      out.push(full);
    }
  }
  return out;
}

const isSource = (name) => name.endsWith('.ts');
const isText = (name) => name.endsWith('.ts') || name.endsWith('.js') || name.endsWith('.mjs') || name.endsWith('.json') || name.endsWith('.md');

function specifiersOf(text) {
  const stripped = text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');
  const out = [];
  const patterns = [
    /(?:^|\n)\s*import\s+(?:[^'";\n]*?\s+from\s+)?['"]([^'"]+)['"]/g,
    /(?:^|\n)\s*export\s+(?:\*|\{[^}]*\})\s*(?:as\s+\w+\s*)?from\s+['"]([^'"]+)['"]/g,
    /import\s*\(\s*['"]([^'"]+)['"]\s*\)/g,
  ];
  for (const pattern of patterns) {
    for (const match of stripped.matchAll(pattern)) out.push(match[1]);
  }
  return out;
}

function isModelSdk(specifier) {
  return MODEL_SDK_PREFIXES.some((prefix) =>
    prefix.endsWith('/') ? specifier.startsWith(prefix) : specifier === prefix || specifier.startsWith(`${prefix}/`),
  );
}

function targetLayerOf(root, file, specifier) {
  const srcRoot = join(root, 'packages', 'microglia', 'src');
  if (specifier.startsWith('@agentix-e/microglia/')) {
    return { kind: 'alias', layer: specifier.slice('@agentix-e/microglia/'.length).split('/')[0] };
  }
  if (specifier === '@agentix-e/microglia') return { kind: 'alias', layer: '' };
  if (!specifier.startsWith('.')) return { kind: 'external' };
  const resolved = resolve(dirname(file), specifier);
  const rel = toPosix(relative(srcRoot, resolved));
  if (rel.startsWith('..')) return { kind: 'outside' };
  const segments = rel.split('/');
  const layer = segments.length === 1 ? segments[0].replace(/\.ts$/, '') : segments[0];
  return { kind: 'relative', layer };
}

/**
 * Scan one tree and return `{ findings, scanned }`.
 *
 * `root` is the repository root a caller wants audited: the real tree, or a fixture tree the
 * self-test has just built with one injected violation.
 */
export function scanTree(root) {
  const findings = [];
  const scannedSource = new Set();
  const scannedWord = new Set();
  const presentSubpaths = [];
  const add = (rule, file, message) => findings.push({ rule, file: toPosix(relative(root, file)), message });

  for (const subpath of NEW_SUBPATHS) {
    const dir = join(root, 'packages', 'microglia', 'src', subpath);
    if (!isDirectory(dir)) continue;
    presentSubpaths.push(subpath);
    const allowed = [subpath, ...ALLOWED_DEPENDENCIES[subpath]];
    const files = walkFiles(dir, { accept: isSource, skipDirectories: ['__tests__', 'bin'] });
    for (const file of files) {
      scannedSource.add(file);
      scannedWord.add(file);
      const text = readFileSync(file, 'utf8');
      for (const specifier of specifiersOf(text)) {
        const target = targetLayerOf(root, file, specifier);
        if (target.kind === 'external') {
          if (specifier.startsWith('node:')) {
            add('zero-dependency', file, `new subpath imports node builtin ${specifier}`);
          } else if (subpath === 'grader' && isModelSdk(specifier)) {
            add('coupling', file, `grader must not import model SDK ${specifier}`);
          } else {
            add('zero-dependency', file, `new subpath imports external package ${specifier}`);
          }
        } else if (target.kind === 'outside') {
          add('coupling', file, `imports ${specifier} outside the SDK source`);
        } else if (target.kind === 'alias' && target.layer === '') {
          add('coupling', file, `imports the package root, which re-exports every layer`);
        } else if (!allowed.includes(target.layer)) {
          add('coupling', file, `${subpath} must not import ${target.layer || specifier}`);
        }
      }
      for (const match of text.matchAll(PRODUCT_WORD_PATTERN)) {
        add('product-word', file, `names ${String(match[0])}`);
      }
    }
  }

  // `./control-plane` stays a leaf: it may not import any new subpath.
  const controlPlaneDir = join(root, 'packages', 'microglia', 'src', 'control-plane');
  for (const file of walkFiles(controlPlaneDir, { accept: isSource, skipDirectories: ['__tests__'] })) {
    scannedSource.add(file);
    const text = readFileSync(file, 'utf8');
    for (const specifier of specifiersOf(text)) {
      const target = targetLayerOf(root, file, specifier);
      if (target.kind !== 'external' && NEW_SUBPATHS.includes(target.layer)) {
        add('coupling', file, `control-plane must not import new subpath ${target.layer}`);
      }
    }
  }

  // No product module — SDK or server — may import the evaluation layer.
  for (const unit of ['packages/microglia/src', 'packages/server/src']) {
    const dir = join(root, unit);
    const files = walkFiles(dir, {
      accept: isSource,
      skipDirectories: ['__tests__', 'bin'],
    });
    for (const file of files) {
      const rel = toPosix(relative(root, file));
      if (rel.startsWith('packages/microglia/src/eval/')) continue;
      if (NEW_SUBPATHS.some((subpath) => rel.startsWith(`packages/microglia/src/${subpath}/`))) continue;
      scannedSource.add(file);
      const text = readFileSync(file, 'utf8');
      for (const specifier of specifiersOf(text)) {
        const isEvalAlias = specifier === '@agentix-e/microglia/eval' || specifier.startsWith('@agentix-e/microglia/eval/');
        const resolved = resolve(dirname(file), specifier);
        const intoEval =
          specifier.startsWith('.') &&
          (toPosix(relative(join(root, 'packages', 'microglia', 'src', 'eval'), resolved)) === '' ||
            !toPosix(relative(join(root, 'packages', 'microglia', 'src', 'eval'), resolved)).startsWith('..'));
        if (isEvalAlias || intoEval) add('coupling', file, `product module imports eval: ${specifier}`);
      }
    }
  }

  // Guides and the generic example host: no competitor or host product names.
  const wordFiles = [
    ...walkFiles(join(root, 'docs', 'guides'), { accept: isText, skipDirectories: ['node_modules'] }),
    ...walkFiles(join(root, 'examples', 'generic-host'), { accept: isText, skipDirectories: ['node_modules'] }),
  ];
  for (const file of wordFiles) {
    scannedWord.add(file);
    const text = readFileSync(file, 'utf8');
    for (const match of text.matchAll(PRODUCT_WORD_PATTERN)) {
      add('product-word', file, `names ${String(match[0])}`);
    }
  }

  // Manifests: zero runtime dependency for the SDK, exact allowlist for the server.
  const packageDirs = existsDirectory(join(root, 'packages'))
    ? readdirSync(join(root, 'packages'), { withFileTypes: true })
        .filter((entry) => entry.isDirectory())
        .map((entry) => join(root, 'packages', entry.name, 'package.json'))
    : [];
  for (const manifestPath of packageDirs) {
    if (!isFile(manifestPath)) continue;
    const rel = toPosix(relative(root, manifestPath));
    const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
    const allowed = EXTERNAL_DEPENDENCY_ALLOWLIST[rel] ?? [];
    const dependencies = Object.keys(manifest.dependencies ?? {});
    if (rel === 'packages/microglia/package.json') {
      if (dependencies.length > 0) {
        add('zero-dependency', manifestPath, `the SDK declares runtime dependencies: ${dependencies.join(', ')}`);
      }
      for (const field of ['optionalDependencies', 'peerDependencies']) {
        const extra = Object.keys(manifest[field] ?? {});
        if (extra.length > 0) add('zero-dependency', manifestPath, `the SDK declares ${field}: ${extra.join(', ')}`);
      }
      continue;
    }
    const external = dependencies.filter((name) => !name.startsWith('@agentix-e/') && !allowed.includes(name));
    if (external.length > 0) {
      add('zero-dependency', manifestPath, `runtime dependencies outside the allowlist: ${external.join(', ')}`);
    }
  }

  return {
    findings,
    scanned: {
      sourceFiles: scannedSource.size,
      wordFiles: scannedWord.size,
      presentSubpaths,
    },
  };
}

function existsDirectory(path) {
  return isDirectory(path);
}

function runSelfTest() {
  const base = mkdtempSync(join(tmpdir(), 'microglia-product-guard-'));
  const cases = [];
  try {
    const cleanFiles = {
      'packages/microglia/package.json': JSON.stringify({ name: '@agentix-e/microglia', dependencies: {} }),
      'packages/server/package.json': JSON.stringify({
        name: '@agentix-e/microglia-server',
        dependencies: { '@agentix-e/microglia': 'workspace:*', hono: '^4.0.0' },
      }),
      'packages/microglia/src/protocol/index.ts': 'export const protocol = 1;\n',
      'packages/microglia/src/store/index.ts': 'export const store = 1;\n',
      'packages/microglia/src/transport/index.ts': 'export const transport = 1;\n',
      'packages/microglia/src/control-plane/core.ts': "import { protocol } from '../protocol/index.js';\nexport const core = protocol;\n",
      'packages/microglia/src/ingest/util.ts': 'export const util = 1;\n',
      'packages/microglia/src/ingest/index.ts':
        "import { protocol } from '../protocol/index.js';\nimport { util } from './util.js';\nexport const ingest = protocol + util;\n",
      'packages/microglia/src/factory/index.ts':
        "import { protocol } from '@agentix-e/microglia/protocol';\nimport { store } from '../store/index.js';\nexport const factory = protocol + store;\n",
      'packages/microglia/src/grader/judge.ts':
        "import { transport } from '../transport/index.js';\nexport const judge = transport;\n",
      'docs/guides/host-assembly.md': '# Host assembly\n\nA generic host wires its own models.\n',
      'examples/generic-host/index.ts': "export const hostName = 'example-host';\n",
    };
    const writeTree = (dir, overrides = {}) => {
      rmSync(dir, { recursive: true, force: true });
      for (const [rel, content] of Object.entries({ ...cleanFiles, ...overrides })) {
        const target = join(dir, rel);
        mkdirSync(dirname(target), { recursive: true });
        writeFileSync(target, content);
      }
    };
    const check = (name, overrides, expectation) => {
      const dir = join(base, name);
      writeTree(dir, overrides);
      const result = scanTree(dir);
      const ok = expectation(result.findings, result.scanned);
      cases.push({ name, ok, detail: JSON.stringify(result.findings) });
    };

    check('clean tree passes', {}, (findings) => findings.length === 0);
    check(
      'known allowed layers pass',
      {
        'packages/microglia/src/runner/index.ts':
          "import { protocol } from '../protocol/index.js';\nimport { factory } from '../factory/index.js';\nimport { grader } from '../grader/index.js';\nexport const runner = protocol + factory + grader;\n",
      },
      (findings) => findings.length === 0,
    );
    check(
      'ingest importing eval is caught',
      { 'packages/microglia/src/ingest/leak.ts': "import { x } from '../eval/index.js';\nexport const leak = x;\n" },
      (findings) =>
        findings.length === 1 &&
        findings[0].rule === 'coupling' &&
        findings[0].file.endsWith('ingest/leak.ts') &&
        findings[0].message.includes('eval'),
    );
    check(
      'factory importing a disallowed layer is caught',
      { 'packages/microglia/src/factory/leak.ts': "import { judge } from '../grader/judge.js';\nexport const leak = judge;\n" },
      (findings) =>
        findings.length === 1 && findings[0].rule === 'coupling' && findings[0].message.includes('grader'),
    );
    check(
      'grader importing a model SDK is caught by name',
      {
        'packages/microglia/src/grader/judge.ts':
          "import OpenAI from 'openai';\nimport { transport } from '../transport/index.js';\nexport const judge = [OpenAI, transport];\n",
      },
      (findings) =>
        findings.some(
          (finding) => finding.rule === 'coupling' && finding.message.includes('grader must not import model SDK openai'),
        ),
    );
    check(
      'new subpath importing an external package is caught',
      { 'packages/microglia/src/analytics/leak.ts': "import merge from 'lodash/merge';\nexport const leak = merge;\n" },
      (findings) =>
        findings.length === 1 &&
        findings[0].rule === 'zero-dependency' &&
        findings[0].message.includes('external package'),
    );
    check(
      'new subpath importing a node builtin is caught',
      { 'packages/microglia/src/ingest/leak.ts': "import { readFile } from 'node:fs/promises';\nexport const leak = readFile;\n" },
      (findings) =>
        findings.length === 1 &&
        findings[0].rule === 'zero-dependency' &&
        findings[0].message.includes('node builtin node:fs/promises'),
    );
    check(
      'control-plane importing a new subpath is caught',
      { 'packages/microglia/src/control-plane/leak.ts': "import { ingest } from '../ingest/index.js';\nexport const leak = ingest;\n" },
      (findings) =>
        findings.length === 1 &&
        findings[0].rule === 'coupling' &&
        findings[0].message.includes('control-plane must not import new subpath ingest'),
    );
    check(
      'existing product module importing eval is caught',
      {
        'packages/microglia/src/store/leak.ts':
          "import { x } from '@agentix-e/microglia/eval';\nexport const leak = x;\n",
      },
      (findings) =>
        findings.length === 1 && findings[0].rule === 'coupling' && findings[0].message.includes('imports eval'),
    );
    check(
      'competitor word in a new subpath is caught',
      { 'packages/microglia/src/ingest/notes.ts': '// differs from Mem0 on write-time filtering\nexport const note = 1;\n' },
      (findings) =>
        findings.length === 1 &&
        findings[0].rule === 'product-word' &&
        findings[0].message.toLowerCase().includes('mem0'),
    );
    check(
      'competitor word in a guide is caught',
      { 'docs/guides/host-assembly.md': '# Host assembly\n\nWorks alongside LangChain and friends.\n' },
      (findings) =>
        findings.length === 1 &&
        findings[0].rule === 'product-word' &&
        findings[0].message.toLowerCase().includes('langchain'),
    );
    check(
      'competitor word in the generic example host is caught',
      { 'examples/generic-host/index.ts': "export const hostName = 'Zep replacement';\n" },
      (findings) =>
        findings.length === 1 &&
        findings[0].rule === 'product-word' &&
        findings[0].message.toLowerCase().includes('zep'),
    );
    check(
      'SDK runtime dependency is caught',
      {
        'packages/microglia/package.json': JSON.stringify({
          name: '@agentix-e/microglia',
          dependencies: { openai: '^4.0.0' },
        }),
      },
      (findings) =>
        findings.length === 1 &&
        findings[0].rule === 'zero-dependency' &&
        findings[0].message.includes('SDK declares runtime dependencies'),
    );
    check(
      'unlisted server dependency is caught',
      {
        'packages/server/package.json': JSON.stringify({
          name: '@agentix-e/microglia-server',
          dependencies: { '@agentix-e/microglia': 'workspace:*', hono: '^4.0.0', axios: '^1.0.0' },
        }),
      },
      (findings) =>
        findings.length === 1 &&
        findings[0].rule === 'zero-dependency' &&
        findings[0].message.includes('outside the allowlist: axios'),
    );

    const failed = cases.filter((entry) => !entry.ok);
    if (failed.length > 0) {
      for (const entry of failed) process.stderr.write(`product guard self-test: ${entry.name} failed: ${entry.detail}\n`);
      process.exit(1);
    }
    process.stdout.write(`product guard self-test: ${String(cases.length)} cases pass (violations rejected, clean tree accepted)\n`);
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
}

function main() {
  if (!PRODUCT_WORD_PATTERN.test('a mem0 store')) {
    process.stderr.write('product guard: word scanner is inert\n');
    process.exit(1);
  }
  if (PRODUCT_WORD_PATTERN.test('a generic note about summarising paragraphs')) {
    process.stderr.write('product guard: word scanner flags clean prose\n');
    process.exit(1);
  }
  runSelfTest();
  if (process.argv.includes('--self-test')) return;
  const result = scanTree(ROOT);
  if (result.findings.length > 0) {
    for (const finding of result.findings) {
      process.stderr.write(`product guard: ${finding.rule} ${finding.file}: ${finding.message}\n`);
    }
    process.exit(1);
  }
  process.stdout.write(
    `product guard: 0 findings; scanned ${String(result.scanned.sourceFiles)} source files, ${String(
      result.scanned.wordFiles,
    )} word-scanned files; new subpaths present: ${String(result.scanned.presentSubpaths.length)}/${String(
      NEW_SUBPATHS.length,
    )}\n`,
  );
}

if (process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main();
}
