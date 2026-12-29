#!/usr/bin/env node
/**
 * Repository audit: the rules that are cheaper to enforce than to review.
 *
 * Every check here exists because it caught — or would have caught — a real
 * mistake in this repository. The audit is part of `pnpm check`, so a violation
 * fails the build rather than living in a style guide.
 */
import { readFile, readdir, stat } from 'node:fs/promises';
import { dirname, join, relative } from 'node:path';

const ROOT = new URL('..', import.meta.url).pathname;
const failures = [];
const fail = (check, message) => failures.push(`${check}: ${message}`);

async function* walk(dir) {
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    if (entry.name === 'node_modules' || entry.name === 'dist' || entry.name === '.git') continue;
    if (entry.name === 'coverage' || entry.name === '.cache') continue;
    const full = join(dir, entry.name);
    if (entry.isDirectory()) yield* walk(full);
    else yield full;
  }
}

const isCode = (path) => path.endsWith('.ts') || path.endsWith('.mjs');
const isTest = (path) => path.includes('__tests__') || path.endsWith('.test.ts');

const RUNTIME_ALLOWLIST = {
  'packages/server/package.json': new Set(['hono', '@hono/node-server']),
};

const SECRET = /\b(sk-[A-Za-z0-9]{16,}|github_pat_[A-Za-z0-9_]{20,}|ghp_[A-Za-z0-9]{20,})\b/;
const CJK = /[\u4e00-\u9fff]/;
const FORBIDDEN = [
  { pattern: /\bTODO\b|\bFIXME\b|\bXXX\b|\bHACK\b/, why: 'unfinished marker' },
  { pattern: /v8 ignore|istanbul ignore|c8 ignore/, why: 'coverage suppression' },
  { pattern: /\bas any\b|:\s*any\b|<any>/, why: 'untyped escape hatch' },
  { pattern: /\.skip\(|\.todo\(/, why: 'skipped test' },
  { pattern: /\bonly\(/, why: 'focused test' },
  { pattern: /console\.(log|debug)\(/, why: 'stray logging' },
];

for await (const path of walk(ROOT)) {
  const rel = relative(ROOT, path);
  if (rel.startsWith('poc/results') || rel.startsWith('bench/results')) continue;
  // The audit states the forbidden patterns as data, so it cannot be scanned by
  // the same rules without matching its own source.
  if (rel === 'scripts/audit.mjs') continue;
  if (!isCode(rel)) continue;
  const text = await readFile(path, 'utf8');
  for (const line of text.split('\n')) {
    if (SECRET.test(line)) fail('secrets', `${rel}: looks like a credential`);
    if (CJK.test(line)) fail('language', `${rel}: non-English text in code`);
  }
  if (isTest(rel)) continue;
  for (const rule of FORBIDDEN) {
    if (rule.pattern.test(text)) fail('code-quality', `${rel}: ${rule.why}`);
  }
}

// Package manifests: the exports contract a consumer depends on.
for await (const path of walk(join(ROOT, 'packages'))) {
  if (!path.endsWith('package.json')) continue;
  const rel = relative(ROOT, path);
  const manifest = JSON.parse(await readFile(path, 'utf8'));
  for (const field of ['name', 'version', 'license', 'type', 'exports', 'files']) {
    if (manifest[field] === undefined) fail('manifest', `${rel}: missing ${field}`);
  }
  if (manifest.sideEffects !== false) fail('manifest', `${rel}: sideEffects must be false`);
  if (manifest.engines?.node === undefined) fail('manifest', `${rel}: missing engines.node`);
  // Internal packages are the point of a monorepo; an external runtime
  // dependency is what would break the zero-install and browser guarantees.
  //
  // One package is allowed a named exception: the server speaks HTTP and nothing
  // else, so it may depend on a router. The allowlist is exact — adding a second
  // dependency to `node`, or any dependency to `core` or `browser`, is a decision
  // that has to be written here rather than discovered in a lockfile.
  const allowed = RUNTIME_ALLOWLIST[rel] ?? new Set();
  const external = Object.keys(manifest.dependencies ?? {}).filter(
    (name) => !name.startsWith('@agentix-e/') && !allowed.has(name),
  );
  if (external.length > 0) {
    fail('manifest', `${rel}: external runtime dependency (${external.join(', ')})`);
  }
}

// Workflows: no soft failures. A green build must mean the checks ran.
for await (const path of walk(join(ROOT, '.github'))) {
  if (!path.endsWith('.yml') && !path.endsWith('.yaml')) continue;
  const rel = relative(ROOT, path);
  const text = await readFile(path, 'utf8');
  if (/continue-on-error:\s*true/.test(text)) fail('workflow', `${rel}: continue-on-error`);
  if (/\|\|\s*true/.test(text)) fail('workflow', `${rel}: "|| true" masks failures`);
  if (/\bnpx\s+.*--no-verify\b/.test(text)) fail('workflow', `${rel}: skipped hooks`);
}

// The repository must carry both documents a reader needs.
for (const doc of ['README.md', 'docs/USER-GUIDE.md', 'docs/ARCHITECTURE.md', 'docs/GLOSSARY.md']) {
  const exists = await stat(join(ROOT, doc)).then(() => true, () => false);
  if (!exists) fail('docs', `${doc} is missing`);
}

// The repository boundary, enforced rather than remembered.
//
// This repo is the product and the evidence that gates it: code, the external
// documents a developer needs, and the workflows that run both. Project-level
// narratives — a whitepaper, a technical design, a roadmap, an audit log or a
// progress log — describe the project rather than the library and are written
// for an audience that is not a host developer, so they belong outside this
// repository. The allowlists below make a document that drifts back a red build
// instead of a slow untangling two releases later.
const ALLOWED_ROOT_DOCUMENTS = new Set(['README.md', 'CHANGELOG.md']);
const ALLOWED_DOCS_DOCUMENTS = new Set(['ARCHITECTURE.md', 'BENCHMARKS.md', 'GLOSSARY.md', 'QUICKSTART.md', 'USER-GUIDE.md']);
for (const entry of await readdir(ROOT, { withFileTypes: true })) {
  if (!entry.isFile() || !entry.name.endsWith('.md')) continue;
  if (!ALLOWED_ROOT_DOCUMENTS.has(entry.name)) fail('boundary', `${entry.name} is not a product document`);
}
for (const entry of await readdir(join(ROOT, 'docs'), { withFileTypes: true })) {
  if (!entry.isFile() || !entry.name.endsWith('.md')) continue;
  if (!ALLOWED_DOCS_DOCUMENTS.has(entry.name)) fail('boundary', `docs/${entry.name} is not a product document`);
}

// A product document must not depend on files that are not in this repository: a relative link
// that does not resolve is a dead end for the reader, and a cross-repository reference is a
// statement this repository cannot keep true. Both are cheap to check and easy to reintroduce.
{
  const markdown = ['README.md', 'CHANGELOG.md'];
  for (const dir of ['docs', 'packages/microglia', 'packages/ui', 'packages/server']) {
    for (const entry of await readdir(join(ROOT, dir), { withFileTypes: true })) {
      if (entry.isFile() && entry.name.endsWith('.md')) markdown.push(`${dir}/${entry.name}`);
    }
  }
  const CROSS_REPO = /microglia-docs|docs repository|documentation repository|docs repo\b/;
  for (const rel of markdown) {
    const path = join(ROOT, rel);
    const text = await readFile(path, 'utf8');
    if (CROSS_REPO.test(text)) fail('docs', `${rel}: names a separate documentation repository`);
    for (const match of text.matchAll(/\[[^\]]*\]\(([^)\s]+)\)/g)) {
      const target = match[1];
      if (target.startsWith('http') || target.startsWith('mailto:') || target.startsWith('#')) continue;
      const file = target.split('#')[0];
      if (file.length === 0) continue;
      const resolved = join(dirname(path), file);
      const exists = await stat(resolved).then(() => true, () => false);
      if (!exists) fail('docs', `${rel}: relative link does not resolve: ${target}`);
    }
  }
}

// A `TAU_*` variable the code reads is a knob. If no workflow can set it, its
// default is the only value it will ever have -- and a registration whose single
// variable it is cannot be dispatched at all.
//
// This is not hypothetical either. R53's whole treatment is `TAU_INJECTION_NOTE`:
// the driver resolved it, the artefact recorded which level ran, three tests
// covered the resolution, and no workflow passed it -- so the switch existed,
// defaulted to `standard`, and no dispatch could move it. R56's `TAU_DISTILL_FORM`
// was the same shape one iteration earlier.
//
// The scan is the source tree minus the tests: a test sets `TAU_PYTHON` to point
// at an interpreter, which is a local convenience rather than a dispatch control,
// and the allowlist below says so per name rather than by pattern.
{
  const LOCAL_ONLY = {
    TAU_PYTHON: 'the driver tests point this at the interpreter the workflow installs',
    TAU_WORKDIR: 'the driver tests point this at a temporary tau2 checkout',
    TAU_REFERENCE: 'the reference arm path, for a pairing run a developer starts by hand',
  };
  const workflowsText = [];
  const workflows = join(ROOT, '.github', 'workflows');
  for (const entry of await readdir(workflows, { withFileTypes: true })) {
    if (!entry.name.endsWith('.yml')) continue;
    workflowsText.push(await readFile(join(workflows, entry.name), 'utf8'));
  }
  const wired = new Set(
    workflowsText.flatMap((text) => [...text.matchAll(/TAU_[A-Z0-9_]+/g)].map((match) => match[0])),
  );
  const read = new Map();
  for await (const path of walk(join(ROOT, 'packages'))) {
    if (!path.endsWith('.ts') || path.includes('__tests__') || path.endsWith('.d.ts')) continue;
    const text = await readFile(path, 'utf8');
    for (const match of text.matchAll(/TAU_[A-Z0-9_]+/g)) {
      if (!read.has(match[0])) read.set(match[0], relative(ROOT, path));
    }
  }
  for (const [name, where] of read) {
    if (wired.has(name) || name in LOCAL_ONLY) continue;
    fail('workflow', `${where} reads '${name}', and no workflow can set it: its default is its only value`);
  }
}

//
// A rename that edits the call site instead of moving the definition is not
// hypothetical: `poc:typecheck` became `typecheck:lanes` and a workflow step kept
// `pnpm eval:typecheck`, which no package defines. The job failed in twenty
// seconds, which is the gate working -- but only after a push. This check moves
// that failure to the audit, where it belongs.
{
  const pkg = JSON.parse(await readFile(join(ROOT, 'package.json'), 'utf8'));
  const defined = new Set(Object.keys(pkg.scripts ?? {}));
  const workflows = join(ROOT, '.github', 'workflows');
  for (const entry of await readdir(workflows, { withFileTypes: true })) {
    if (!entry.name.endsWith('.yml')) continue;
    const text = await readFile(join(workflows, entry.name), 'utf8');
    for (const line of text.split('\n')) {
      const match = /^\s*(?:-\s*)?run:\s*(.+)$/.exec(line);
      if (match === null) continue;
      // Flags first: `pnpm --silent eval:wait-band` is a call to `eval:wait-band`, and the capture used
      // to take `--silent` because `-` is a legal character in a script name. A checker that reports a
      // flag as a missing script is a checker an operator learns to ignore.
      for (const call of match[1].matchAll(/pnpm\s+(?:-{1,2}[^\s]+\s+)*(?:run\s+)?([a-zA-Z0-9:_-]+)/g)) {
        const name = call[1];
        if (name === 'install' || name === 'exec' || name === 'dlx') continue;
        if (!defined.has(name)) {
          fail('workflow', `${entry.name} calls 'pnpm ${name}', which package.json does not define`);
        }
      }
    }
  }
}

// What ships is what can hurt a consumer. The library declares no runtime
// dependency at all, so this is a statement about the artefact rather than a
// formality; dev-only advisories are reported separately in the audit document
// with the toolchain migration that clears them.
//
// The two failures are named apart because they ask an operator to do different things. An advisory is a
// finding and the fix is a version; a registry that would not answer is not a finding, and the first
// version of this block reported both as "published dependencies have advisories" with the exit status
// sliced off at 200 characters. Two consecutive CI runs on 2026-11-13 failed that way while the same
// command was clean locally, and the message could not say which of the two it was — so the detail is
// kept, and a non-findings failure is retried once before it is believed.
{
  const { execFile } = await import('node:child_process');
  const { promisify } = await import('node:util');
  const run = promisify(execFile);
  const call = async () => {
    try {
      await run('pnpm', ['audit', '--prod'], { cwd: ROOT });
      return undefined;
    } catch (error) {
      const text = [error?.stdout, error?.stderr]
        .filter((part) => typeof part === 'string' && part.trim().length > 0)
        .join('\n')
        .trim();
      return { text, code: typeof error?.code === 'number' ? error.code : null };
    }
  };
  const tail = (text) => text.split('\n').slice(-8).join(' | ').slice(-600);
  // `pnpm audit` exits 1 when it has findings and non-zero for its own errors. A retry is only for the
  // second kind: retrying a finding would turn a decision into a race. Three attempts with a widening
  // pause, because the failure this exists for is a shared runner's view of a registry, and a gate that
  // reports "insecure" when it means "unreachable" is a gate that gets switched off.
  let attempt = await call();
  for (const pause of [3000, 9000]) {
    if (attempt === undefined || /vulnerabilit/i.test(attempt.text)) break;
    await new Promise((settle) => setTimeout(settle, pause));
    attempt = await call();
  }
  if (attempt !== undefined) {
    if (/vulnerabilit/i.test(attempt.text)) {
      fail('dependencies', `published dependencies have advisories: ${tail(attempt.text)}`);
    } else {
      fail(
        'dependencies',
        `the published-dependency audit could not run (exit ${String(attempt.code)}): ` +
          `${attempt.text.length === 0 ? 'no output' : tail(attempt.text)}`,
      );
    }
  }
}

// A workflow is executable configuration and nothing compiles it, so the platform is the first reader
// and the only one that ever rejects it. On 2026-11-09 `sota.yml` grew past GitHub's twenty-five-input
// cap on a `workflow_dispatch`: the push produced a run named after the file, no dispatch of any
// workflow could start, and CI was green throughout because `ci.yml` never looked at the others.
{
  const { execFile } = await import('node:child_process');
  const { promisify } = await import('node:util');
  try {
    await promisify(execFile)('python3', ['scripts/check-workflows.py'], { cwd: ROOT });
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    fail('workflow', detail.split('\n').slice(0, 4).join(' ').slice(0, 400));
  }
}

if (failures.length > 0) {
  process.stderr.write(`audit failed (${failures.length})\n`);
  for (const failure of failures) process.stderr.write(`  - ${failure}\n`);
  process.exit(1);
}
process.stdout.write('audit: ok\n');
