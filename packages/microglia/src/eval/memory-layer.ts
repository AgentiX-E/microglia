/**
 * Which journal the τ² driver serves its store from — microglia's own, or cortex's.
 *
 * ## Why this is a module rather than a ternary in the driver
 *
 * The roadmap names this switch as its own round for one reason: the journal a lane serves from is a
 * property of the *treatment*, so a dispatch that meant `cortex` and silently ran microglia's in-process
 * journal would publish a three-arm reading attributed to a memory layer that never touched the store.
 * The same failure family as `tau2-arm-kind.ts` and `store-source.ts`: a misspelt value resolves to the
 * default, the run succeeds, and the artefact cannot tell a treatment from its control.
 *
 * So the resolver is a pure function with one refusal: unset (or blank) means `embedded` — every artefact
 * before R313 ran that way — an explicit `embedded` or `cortex` is returned, and anything else throws
 * before the first episode is bought. The record it returns is what travels in the arm's artefact so a
 * reader can tell a cortex-backed arm from an embedded one without reading the dispatch log.
 *
 * ## The two layers
 *
 *  - `embedded` — `MemoryJournal`, microglia's own in-process journal. The default, and the configuration
 *    every reading before R313 was taken on.
 *  - `cortex` — `CortexJournal` over a cortex `Storage`. The driver imports cortex's own `SqliteStorage`
 *    from the module `CORTEX_STORAGE_DIST` names (the same convention as `scripts/cortex-conformance.mjs`),
 *    so the store written is cortex's, not a structural copy of it. The admission gate is cortex's own
 *    threshold: an item below it is withheld on open, which is what "cortex is the memory layer" means.
 */
export type Tau2MemoryLayer = 'embedded' | 'cortex';

export const TAU2_MEMORY_LAYERS: readonly Tau2MemoryLayer[] = ['embedded', 'cortex'];

/**
 * What the arm record carries about the layer it served from.
 *
 * `storage` names the concrete journal in both configurations rather than leaving it to be inferred from
 * `kind`: a reader holding two artefacts — one from before this field existed, one from after — needs the
 * difference to be stated, and `admit` is `null` for the embedded journal because it has no gate rather
 * than a gate at zero.
 */
export type Tau2MemoryLayerRecord = {
  readonly kind: Tau2MemoryLayer;
  readonly storage: 'MemoryJournal' | 'SqliteStorage';
  readonly admit: number | null;
};

export function resolveMemoryLayer(
  env: Readonly<Record<string, string | undefined>>,
): Tau2MemoryLayer {
  const raw = (env['TAU_MEMORY_LAYER'] ?? '').trim();
  if (raw === '') return 'embedded';
  if (raw === 'embedded' || raw === 'cortex') return raw;
  throw new Error(
    `TAU_MEMORY_LAYER must be unset or one of ${TAU2_MEMORY_LAYERS.join(', ')}, not '${raw}': ` +
      'a misspelt value would run the default journal under the treatment name',
  );
}

/** The record an embedded-journal arm publishes. Absence would read as "not measured". */
export function embeddedMemoryLayerRecord(): Tau2MemoryLayerRecord {
  return { kind: 'embedded', storage: 'MemoryJournal', admit: null };
}

/** The record a cortex-backed arm publishes. The gate is cortex's threshold, validated here. */
export function cortexMemoryLayerRecord(admit: number): Tau2MemoryLayerRecord {
  if (!Number.isFinite(admit) || admit < 0 || admit > 1) {
    throw new Error(
      `cortex admission threshold must be a finite number in [0, 1], got ${String(admit)}`,
    );
  }
  return { kind: 'cortex', storage: 'SqliteStorage', admit };
}

/**
 * The module the driver imports `SqliteStorage` from, or a refusal that names the missing variable.
 *
 * Empty is read as unset for the same reason `tau2-driver.ts` reads every workflow variable that way: a
 * variable a workflow did not configure renders as `''`, and a path of `''` would fail later as a module
 * resolution error that says nothing about which switch asked for it.
 */
export function cortexStorageDist(
  env: Readonly<Record<string, string | undefined>>,
): string {
  const dist = (env['CORTEX_STORAGE_DIST'] ?? '').trim();
  if (dist === '') {
    throw new Error(
      'TAU_MEMORY_LAYER=cortex requires CORTEX_STORAGE_DIST pointing at cortex-storage\'s sqlite module',
    );
  }
  return dist;
}

/** The optional SQLite filename for the cortex store; absent means `:memory:`. */
export function cortexStorageFile(
  env: Readonly<Record<string, string | undefined>>,
): string | undefined {
  const file = (env['TAU_CORTEX_STORAGE'] ?? '').trim();
  return file === '' ? undefined : file;
}
