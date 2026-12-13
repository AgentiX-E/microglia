/**
 * R40's reading: the layer table recomputed from the tree, not remembered.
 *
 * `PROGRESS` §136 published a table — 11,764 lines of text-to-SQL, 37.2% of the repository, none of
 * it in `core` — and every number in it was measured once by hand. That is the failure mode this
 * record has repaired four times in other layers: a claimed number with no recomputation is one
 * merge away from being false and nobody notices, because the sentence keeps rendering.
 *
 * So the same table is a command. It walks every production module in `packages/*`, counts its
 * lines, counts the scenario words that appear in **code** rather than in comments, classifies it
 * against the deferral table, and reads the package import graph. Three gates decide whether the
 * answer is publishable: every coupled module has a verdict (`V72`), no package imports upward
 * (`V73`), and `core` names no scenario at all (`V74`).
 *
 * No model call. No artefact input. The output changes only when the source does, which is what
 * makes it diffable in CI on every push.
 */
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import {
  LAYER_ORDER,
  LAYER_SOURCES,
  NESTED_LAYERS,
  coupledShare,
  coreGate,
  importEdges,
  isProductionModulePath,
  layerGate,
  layerTotals,
  moduleRow,
  NON_PRODUCTION_DIRS,
  totalityGate,
  type Layer,
  type ModuleSource,
} from '../coupling.js';
import { REPO_ROOT, writeJson } from './lib.js';

const ROOT = REPO_ROOT;

function collect(dir: string, pkg: Layer, into: ModuleSource[], skip: ReadonlySet<string>): void {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (skip.has(path)) continue;
    if (entry.isDirectory()) {
      if (NON_PRODUCTION_DIRS.has(entry.name)) continue;
      collect(path, pkg, into, skip);
      continue;
    }
    if (!isProductionModulePath(path)) continue;
    into.push({ path: path.slice(ROOT.length + 1), pkg, source: readFileSync(path, 'utf8') });
  }
}

const sources: ModuleSource[] = [];
// `core` is the package root minus the four directories below it, so it is walked last with those
// four skipped; the order is otherwise irrelevant because each walk owns a subtree.
for (const layer of [...NESTED_LAYERS, 'node'] as const) {
  const dir = join(ROOT, LAYER_SOURCES[layer]);
  if (existsSync(dir)) collect(dir, layer, sources, new Set());
}
const claimed = new Set(NESTED_LAYERS.map((layer) => join(ROOT, LAYER_SOURCES[layer])));
const coreDir = join(ROOT, LAYER_SOURCES.core);
if (existsSync(coreDir)) collect(coreDir, 'core', sources, claimed);

const rows = sources.map(moduleRow);
const edges = importEdges(sources);
const layers = layerTotals(rows);
const gates = [totalityGate({ scanned: sources.length, rows }), layerGate(edges), coreGate(rows)];

/** Modules that name a scenario, with the verdict that decides whether that is allowed. */
const coupled = rows
  .filter((row) => row.codeWords.length > 0)
  .map((row) => ({
    pkg: row.pkg,
    module: row.module,
    path: row.path,
    lines: row.lines,
    words: row.codeWords,
    verdict: row.verdict,
    reason: row.reason,
  }))
  .sort((left, right) => left.path.localeCompare(right.path));

/** Modules that mention a scenario only in a comment: published, and deliberately not enforced. */
const commentOnly = rows
  .filter((row) => row.codeWords.length === 0 && row.commentWords.length > 0)
  .map((row) => ({ pkg: row.pkg, module: row.module, words: row.commentWords }))
  .sort((left, right) => left.module.localeCompare(right.module));

const sql = layers.find((layer) => layer.layer === 'sql');
const core = layers.find((layer) => layer.layer === 'core');
const deferred = rows.filter((row) => row.verdict === 'deferred');
const totalLines = layers.reduce((sum, layer) => sum + layer.lines, 0);

const statement = `the scenario is ${String(sql?.lines ?? 0)} of ${String(totalLines)} production lines `
  + `across ${String(sources.length)} modules: ${String(sql?.modules ?? 0)} adapter modules in \`sql\`, `
  + `${String(deferred.length)} deferred with a reason, and \`core\` at ${String(core?.coupled ?? 0)} coupled `
  + `modules of ${String(core?.modules ?? 0)}; ${String(edges.length)} package edges, `
  + `${String(edges.filter((edge) => edge.upward).length)} of them upward.`;

await writeJson('poc-coupling', {
  id: 'poc-coupling',
  title: 'The scenario\'s size, recomputed from the tree on every push',
  source: 'worktree',
  scanned: sources.length,
  totals: {
    modules: sources.length,
    lines: totalLines,
    adapterLines: sql?.lines ?? 0,
    deferredLines: deferred.reduce((sum, row) => sum + row.lines, 0),
    coupledShare: coupledShare(rows),
  },
  layers,
  edges,
  coupled,
  commentOnly,
  gates,
  statement: statement.replace(/\s+/g, ' ').trim(),
});
