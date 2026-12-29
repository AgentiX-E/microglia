#!/usr/bin/env node
/**
 * The release contract: what "ready to publish" means, checked rather than remembered.
 *
 * `pnpm build` proves the workspace compiles; `pnpm test` proves the source behaves. Neither of
 * them says what a consumer receives from the registry. A tarball can lose its README, carry a
 * build-info file, ship an export whose target is missing, or hold `workspace:*` in a dependency
 * field because it was packed with the wrong tool — and every one of those passes both of the
 * other two gates. This script is the gate between the repository and `npm publish`:
 *
 *   1. manifests: name, version, MIT licence, repository directory, `publishConfig.access`, the
 *      `files` list, and one version across the three publish units;
 *   2. the legal and landing documents: a LICENSE identical to the repository root and a README
 *      that names the package, per unit;
 *   3. the tarballs: `pnpm pack` every unit (pnpm is what rewrites `workspace:*`), then read the
 *      archive back — every `exports` / `main` / `types` / `bin` target must be inside it, and no
 *      `.tsbuildinfo`, test, or `src/` path may be;
 *   4. the packed manifests: no `workspace:` dependency survives, internal dependencies pin the
 *      unit's own version;
 *   5. the consumer smoke: extract the SDK tarball into a clean `node_modules`, import every
 *      subpath with Node, and run the packaged CLI (`--help`). A package that installs and cannot
 *      be imported is not publishable whatever its manifest says.
 *
 * Pure checks take their inputs as data so `--self-test` can mutate a good fixture one defect at a
 * time and require each defect to be reported. A checker that never rejects anything passes every
 * fixture.
 *
 * Usage:
 *   node scripts/release-check.mjs             # the gate (needs a prior `pnpm build`)
 *   node scripts/release-check.mjs --self-test # mutation tests for the pure checks
 */
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const UNITS = ['microglia', 'ui', 'server'];
const REPO_URL = 'git+https://github.com/AgentiX-E/microglia.git';
const HOMEPAGE = 'https://github.com/AgentiX-E/microglia#readme';
const BUGS = 'https://github.com/AgentiX-E/microglia/issues';
const SEMVER = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/;

/** Every export target of a manifest, as package-relative paths without the leading `./`. */
export function exportTargets(manifest) {
  const targets = [];
  for (const entry of Object.values(manifest.exports ?? {})) {
    if (typeof entry === 'string') targets.push(entry);
    else if (entry && typeof entry === 'object') {
      for (const value of Object.values(entry)) if (typeof value === 'string') targets.push(value);
    }
  }
  if (typeof manifest.main === 'string') targets.push(manifest.main);
  if (typeof manifest.types === 'string') targets.push(manifest.types);
  if (manifest.bin && typeof manifest.bin === 'object') {
    for (const value of Object.values(manifest.bin)) if (typeof value === 'string') targets.push(value);
  }
  return [...new Set(targets.map((t) => t.replace(/^\.\//, '')))];
}

/** Manifest-level problems. `dir` is the unit's directory, e.g. `packages/microglia`. */
export function manifestProblems(manifest, dir) {
  const problems = [];
  const need = (ok, message) => {
    if (!ok) problems.push(message);
  };
  need(typeof manifest.name === 'string' && manifest.name.startsWith('@agentix-e/'), `${dir}: name is not scoped @agentix-e/`);
  need(typeof manifest.version === 'string' && SEMVER.test(manifest.version), `${dir}: version is not semver`);
  need(manifest.license === 'MIT', `${dir}: license is not MIT`);
  need(manifest.type === 'module', `${dir}: type is not module`);
  need(manifest.sideEffects === false, `${dir}: sideEffects is not false`);
  need(typeof manifest.description === 'string' && manifest.description.length > 20, `${dir}: description is missing`);
  need(typeof manifest.engines?.node === 'string' && manifest.engines.node.length > 0, `${dir}: engines.node is missing`);
  need(Array.isArray(manifest.files) && manifest.files.includes('dist'), `${dir}: files does not include dist`);
  need(manifest.files?.some((f) => String(f).includes('tsbuildinfo')), `${dir}: files does not exclude tsbuildinfo`);
  need(manifest.publishConfig?.access === 'public', `${dir}: publishConfig.access is not public`);
  need(manifest.repository?.type === 'git', `${dir}: repository.type is not git`);
  need(manifest.repository?.url === REPO_URL, `${dir}: repository.url is not the canonical remote`);
  need(manifest.repository?.directory === dir, `${dir}: repository.directory is not ${dir}`);
  need(manifest.homepage === HOMEPAGE, `${dir}: homepage is not the canonical page`);
  need(manifest.bugs?.url === BUGS, `${dir}: bugs.url is not the issue tracker`);
  need(Object.keys(manifest.exports ?? {}).length > 0, `${dir}: exports is empty`);
  for (const target of exportTargets(manifest)) {
    need(target.startsWith('dist/'), `${dir}: export target ${target} is outside dist`);
  }
  return problems;
}

/**
 * Tarball problems. `entries` are archive paths without the leading `package/`; `packed` is the
 * manifest read back out of the archive; `documents` carries the README and LICENSE bytes.
 */
export function tarballProblems(entries, packed, manifest, documents) {
  const problems = [];
  const have = new Set(entries);
  const need = (ok, message) => {
    if (!ok) problems.push(message);
  };
  const name = manifest.name;
  need(have.has('package.json'), `${name}: tarball has no package.json`);
  need(have.has('README.md'), `${name}: tarball has no README.md`);
  need(have.has('LICENSE'), `${name}: tarball has no LICENSE`);
  need(typeof documents.readme === 'string' && documents.readme.includes(name), `${name}: README does not name the package`);
  need(
    typeof documents.license === 'string' && documents.license === documents.rootLicense && documents.license.startsWith('MIT License'),
    `${name}: LICENSE is missing or differs from the repository root`,
  );
  for (const target of exportTargets(manifest)) {
    need(have.has(target), `${name}: export target missing from tarball: ${target}`);
  }
  for (const entry of entries) {
    need(!entry.endsWith('.tsbuildinfo'), `${name}: tarball carries a build-info file: ${entry}`);
    need(!entry.startsWith('src/'), `${name}: tarball carries sources: ${entry}`);
    need(!entry.includes('__tests__') && !/\.test\.[cm]?js$/.test(entry), `${name}: tarball carries a test: ${entry}`);
    need(!entry.startsWith('node_modules/'), `${name}: tarball carries node_modules: ${entry}`);
  }
  for (const [dep, range] of Object.entries(packed.dependencies ?? {})) {
    need(typeof range === 'string' && !range.startsWith('workspace:'), `${name}: dependency ${dep} still says ${range}`);
    if (dep.startsWith('@agentix-e/')) {
      need(range === manifest.version, `${name}: internal dependency ${dep} pins ${range}, not ${manifest.version}`);
    }
  }
  return problems;
}

/** One version across the units; the release publishes them together. */
export function versionProblems(manifests) {
  const versions = new Set(manifests.map((m) => m.version));
  return versions.size === 1 ? [] : [`versions disagree across units: ${[...versions].join(', ')}`];
}

function tarList(tgz) {
  return execFileSync('tar', ['-tzf', tgz], { encoding: 'utf8' })
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean)
    .filter((l) => l.startsWith('package/'))
    .map((l) => l.slice('package/'.length))
    .filter((l) => l.length > 0 && !l.endsWith('/'));
}

function tarFile(tgz, path) {
  return execFileSync('tar', ['-xOzf', tgz, `package/${path}`], { encoding: 'utf8' });
}

function packUnit(unit, destination) {
  const cwd = join(ROOT, 'packages', unit);
  execFileSync('pnpm', ['pack', '--pack-destination', destination], { cwd, stdio: ['ignore', 'pipe', 'pipe'] });
  const manifest = JSON.parse(readFileSync(join(cwd, 'package.json'), 'utf8'));
  const expected = `${manifest.name.replace(/^@/, '').replace(/\//g, '-')}-${manifest.version}.tgz`;
  const tarball = join(destination, expected);
  if (!existsSync(tarball)) {
    const found = readdirSync(destination).filter((f) => f.endsWith('.tgz'));
    throw new Error(`packing ${unit} produced ${found.join(', ') || 'nothing'}, expected ${expected}`);
  }
  return { manifest, tarball };
}

function consumerSmoke(manifest, tarball, workdir) {
  const problems = [];
  const pkgDir = join(workdir, 'node_modules', '@agentix-e', 'microglia');
  mkdirSync(pkgDir, { recursive: true });
  execFileSync('tar', ['-xzf', tarball, '-C', pkgDir, '--strip-components=1']);
  writeFileSync(join(workdir, 'package.json'), JSON.stringify({ name: 'release-smoke', private: true, type: 'module' }));
  const subpaths = Object.keys(manifest.exports ?? {});
  const script = join(workdir, 'smoke.mjs');
  writeFileSync(
    script,
    [
      `const subpaths = ${JSON.stringify(subpaths)};`,
      `const names = subpaths.map((s) => (s === '.' ? '${manifest.name}' : '${manifest.name}/' + s.slice(2)));`,
      'for (const name of names) {',
      '  const mod = await import(name);',
      '  if (Object.keys(mod).length === 0) throw new Error(name + " exposes nothing");',
      '}',
      `const root = await import("${manifest.name}");`,
      'if (typeof root.openMicroglia !== "function") throw new Error("openMicroglia missing");',
      `const memory = await import("${manifest.name}/memory/node");`,
      'if (typeof memory.JsonlJournal !== "function") throw new Error("JsonlJournal missing");',
      'process.stdout.write("smoke " + names.length + " subpaths\\n");',
    ].join('\n'),
  );
  try {
    execFileSync(process.execPath, [script], { cwd: workdir, stdio: ['ignore', 'pipe', 'pipe'] });
  } catch (error) {
    problems.push(`${manifest.name}: consumer import failed: ${String(error.stderr ?? error.message).slice(0, 300)}`);
  }
  const bin = Object.values(manifest.bin ?? {})[0];
  if (typeof bin !== 'string') {
    problems.push(`${manifest.name}: no bin to smoke`);
  } else {
    const cli = join(pkgDir, bin.replace(/^\.\//, ''));
    try {
      const out = execFileSync(process.execPath, [cli, '--help'], { encoding: 'utf8' });
      if (!out.includes('usage: microglia')) problems.push(`${manifest.name}: CLI --help did not print usage`);
    } catch (error) {
      problems.push(`${manifest.name}: CLI --help failed: ${String(error.stderr ?? error.message).slice(0, 200)}`);
    }
  }
  return problems;
}

function selfTest() {
  const manifest = {
    name: '@agentix-e/microglia',
    version: '1.0.0',
    description: 'A release fixture for the release contract self-test.',
    license: 'MIT',
    type: 'module',
    sideEffects: false,
    engines: { node: '>=20.11.0' },
    files: ['dist', '!dist/**/*.tsbuildinfo'],
    publishConfig: { access: 'public' },
    repository: { type: 'git', url: REPO_URL, directory: 'packages/microglia' },
    homepage: HOMEPAGE,
    bugs: { url: BUGS },
    main: './dist/index.js',
    types: './dist/index.d.ts',
    bin: { microglia: './dist/eval/cli.js' },
    exports: { '.': { types: './dist/index.d.ts', default: './dist/index.js' } },
    dependencies: {},
  };
  const dir = 'packages/microglia';
  let checks = 0;
  const rejected = (label, problems) => {
    if (problems.length === 0) throw new Error(`self-test: a fixture with ${label} was accepted`);
    checks += 1;
  };
  if (manifestProblems(manifest, dir).length !== 0) throw new Error('self-test: the good manifest was rejected');
  for (const [label, mutate] of [
    ['a missing publishConfig', (m) => delete m.publishConfig],
    ['private access', (m) => (m.publishConfig.access = 'restricted')],
    ['a wrong repository directory', (m) => (m.repository.directory = 'packages/core')],
    ['a missing tsbuildinfo exclusion', (m) => (m.files = ['dist'])],
    ['a non-semver version', (m) => (m.version = 'latest')],
    ['an export outside dist', (m) => (m.exports['./x'] = './src/x.ts')],
  ]) {
    const copy = JSON.parse(JSON.stringify(manifest));
    mutate(copy);
    rejected(label, manifestProblems(copy, dir));
  }
  const entries = ['package.json', 'README.md', 'LICENSE', 'dist/index.js', 'dist/index.d.ts', 'dist/eval/cli.js'];
  const documents = {
    readme: '# @agentix-e/microglia',
    license: `MIT License\n\nCopyright (c) 2026 Lambertyan`,
    rootLicense: `MIT License\n\nCopyright (c) 2026 Lambertyan`,
  };
  const packed = JSON.parse(JSON.stringify(manifest));
  if (tarballProblems(entries, packed, manifest, documents).length !== 0) throw new Error('self-test: the good tarball was rejected');
  for (const [label, mutate] of [
    ['a missing export target', (e) => e.splice(e.indexOf('dist/index.js'), 1)],
    ['a tsbuildinfo file', (e) => e.push('dist/.tsbuildinfo')],
    ['a source file', (e) => e.push('src/index.ts')],
    ['a test file', (e) => e.push('dist/__tests__/index.test.js')],
    ['a workspace dependency', (_e, p) => (p.dependencies['@agentix-e/microglia-ui'] = 'workspace:*')],
    ['a mismatched internal pin', (_e, p) => (p.dependencies['@agentix-e/microglia-ui'] = '0.2.0')],
  ]) {
    const e = [...entries];
    const p = JSON.parse(JSON.stringify(packed));
    mutate(e, p);
    rejected(label, tarballProblems(e, p, manifest, { ...documents }));
  }
  for (const [label, docs] of [
    ['a missing README', { ...documents, readme: undefined }],
    ['a README that omits the name', { ...documents, readme: '# microglia' }],
    ['a LICENSE that differs from the root', { ...documents, license: 'Apache License' }],
  ]) {
    rejected(label, tarballProblems(entries, packed, manifest, docs));
  }
  const units = [manifest, JSON.parse(JSON.stringify(manifest)), JSON.parse(JSON.stringify(manifest))];
  if (versionProblems(units).length !== 0) throw new Error('self-test: aligned versions were rejected');
  units[1].version = '2.0.0';
  rejected('a version drift', versionProblems(units));
  process.stdout.write(`release-check self-test: ${checks} mutations rejected\n`);
}

function main() {
  if (process.argv.includes('--self-test')) {
    selfTest();
    return;
  }
  const rootLicense = readFileSync(join(ROOT, 'LICENSE'), 'utf8');
  const problems = [];
  const prepared = [];
  const workdir = mkdtempSync(join(tmpdir(), 'microglia-release-'));
  try {
    for (const unit of UNITS) {
      const dir = `packages/${unit}`;
      const manifest = JSON.parse(readFileSync(join(ROOT, dir, 'package.json'), 'utf8'));
      problems.push(...manifestProblems(manifest, dir));
      const readmePath = join(ROOT, dir, 'README.md');
      const licensePath = join(ROOT, dir, 'LICENSE');
      if (!existsSync(readmePath)) problems.push(`${manifest.name}: ${dir}/README.md is missing`);
      if (!existsSync(licensePath)) problems.push(`${manifest.name}: ${dir}/LICENSE is missing`);
      else if (readFileSync(licensePath, 'utf8') !== rootLicense) problems.push(`${manifest.name}: ${dir}/LICENSE differs from the root`);
      prepared.push({ unit, dir, manifest });
    }
    problems.push(...versionProblems(prepared.map((p) => p.manifest)));
    if (problems.length > 0) throw new Failure(problems);

    const dest = join(workdir, 'tarballs');
    mkdirSync(dest, { recursive: true });
    let subpaths = 0;
    for (const { unit, manifest } of prepared) {
      const { tarball } = packUnit(unit, dest);
      const entries = tarList(tarball);
      const packed = JSON.parse(tarFile(tarball, 'package.json'));
      const docs = {
        readme: entries.includes('README.md') ? tarFile(tarball, 'README.md') : undefined,
        license: entries.includes('LICENSE') ? tarFile(tarball, 'LICENSE') : undefined,
        rootLicense,
      };
      const found = tarballProblems(entries, packed, manifest, docs);
      if (unit === 'microglia') {
        subpaths = Object.keys(manifest.exports ?? {}).length;
        found.push(...consumerSmoke(manifest, tarball, join(workdir, 'consumer')));
      }
      problems.push(...found);
      if (problems.length > 0) throw new Failure(problems);
    }
    process.stdout.write(
      `release-check: ${prepared.length} packages / ${subpaths} SDK subpaths imported / tarballs, manifests and CLI ok\n`,
    );
  } catch (error) {
    if (error instanceof Failure) {
      for (const line of error.problems) process.stderr.write(`release-check: FAIL ${line}\n`);
      process.exit(1);
    }
    process.stderr.write(`release-check: FAIL ${error instanceof Error ? error.message : String(error)}\n`);
    process.exit(1);
  } finally {
    rmSync(workdir, { recursive: true, force: true });
  }
}

class Failure extends Error {
  constructor(problems) {
    super(problems.join('; '));
    this.problems = problems;
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main();
}
