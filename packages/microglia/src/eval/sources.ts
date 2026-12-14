/**
 * One walk over the production tree, for the two readers that must agree about it.
 *
 * The coupling command and `readme-layers.test.ts` both need "every production module, attributed to its
 * layer, counted once". They used to have a copy each, and the copies drifted the first time a layer was
 * added: R305 gave the tree a `ui` layer, the command was taught to walk it, and the test was not — so the
 * README table (checked against the test's walk) and the ledger (written by the command's walk) disagreed
 * about a layer that existed in both. A second walk is a second answer.
 *
 * The shape is two phases rather than one: four layers live *inside* `core`'s directory, so a recursive walk
 * from the top would count them twice. Their directories are claimed first and skipped second.
 */
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import {
  LAYER_ORDER,
  LAYER_SOURCES,
  NESTED_LAYERS,
  NON_PRODUCTION_DIRS,
  isProductionModulePath,
  type Layer,
  type ModuleSource,
} from './coupling.js';

/** Every layer whose directory is walked on its own. `core` goes last, with the nested ones skipped. */
const OWN_DIRECTORY = LAYER_ORDER.filter((layer) => layer !== 'core');

function collect(
  dir: string,
  pkg: Layer,
  into: ModuleSource[],
  skip: ReadonlySet<string>,
  root: string,
): void {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (skip.has(path)) continue;
    if (entry.isDirectory()) {
      if (NON_PRODUCTION_DIRS.has(entry.name)) continue;
      collect(path, pkg, into, skip, root);
      continue;
    }
    if (!isProductionModulePath(path)) continue;
    into.push({ path: path.slice(root.length + 1), pkg, source: readFileSync(path, 'utf8') });
  }
}

/**
 * Every production module under `root`, each attributed to exactly one layer.
 *
 * A layer whose directory is absent is skipped rather than fatal: a partial checkout is a normal state for a
 * repository this size, and the arithmetic that follows is honest about what it did not see.
 */
export function collectLayerSources(root: string): readonly ModuleSource[] {
  const sources: ModuleSource[] = [];
  for (const layer of OWN_DIRECTORY) {
    const dir = join(root, LAYER_SOURCES[layer]);
    if (existsSync(dir)) collect(dir, layer, sources, new Set(), root);
  }
  const claimed = new Set(NESTED_LAYERS.map((layer) => join(root, LAYER_SOURCES[layer])));
  const coreDir = join(root, LAYER_SOURCES.core);
  if (existsSync(coreDir)) collect(coreDir, 'core', sources, claimed, root);
  return sources;
}
