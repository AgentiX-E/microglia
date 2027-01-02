/**
 * The layer table, recomputed from the source tree instead of remembered.
 *
 * This project has claimed for twenty iterations that the library is scenario-agnostic: that the
 * measurement protocol contains no text-to-SQL, that `core` has **zero** scenario words in
 * production code, and that the scenario is a known number of lines in a known place. The claim has
 * been made in a paragraph, measured once by hand, and never recomputed — which is the same failure
 * this record has repaired in four other layers, because a number nobody recomputes is a number
 * that stops being true on the first merge and stays published anyway.
 *
 * So the table becomes a reading. For every production module under `packages/*` it counts lines,
 * counts the scenario words that appear in **code** as opposed to comments, and classifies the
 * module one of three ways:
 *
 *   - **adapter** — it lives in `packages/sql`, which is where a module that mentions a database is
 *     allowed to live;
 *   - **deferred** — it lives elsewhere and mentions a database, and the reason it is not in
 *     `packages/sql` is written down in the table below;
 *   - **general** — it mentions no scenario at all.
 *
 * The classification is the *decision*; the word count is the *evidence*; and `V72` fails when a
 * module with scenario words in it is neither. That is what makes the property enforced rather than
 * asserted: adding `packages/microglia/src/eval/foo.ts` with `sqlite` in it breaks the build until somebody
 * either moves it or writes down why not.
 *
 * **Counting code and not comments is the load-bearing choice.** A module that explains in a comment
 * why it is *not* SQL-specific must not be counted as SQL-specific, and a module that does nothing
 * but mention SQL in a docstring is not coupled to it. The stripper has to understand strings before
 * it understands comments, because `'https://…'` contains `//` and a template literal can contain
 * both — the tests below drive each of those cases, one per shape.
 *
 * Everything here is a pure function over file contents. The walker lives in the bin.
 */
import { round4 } from './resolution.js';

/** The seven package layers, in dependency order: a package may import only from a strictly lower rank. */
export const LAYER_ORDER = ['protocol', 'evaluator', 'core', 'sql', 'eval', 'browser', 'ui', 'node'] as const;

export type Layer = (typeof LAYER_ORDER)[number];

/**
 * The rank of each layer.
 *
 * `eval` and `browser` share a rank because they are siblings that do not import each other, and
 * `node` sits above `browser` because it wraps it. A single total order is enough to express every
 * edge the repository has, and a total order is checkable in one comparison per edge rather than in
 * a hand-written matrix that would be the thing that goes stale.
 */
/**
 * Where each layer's production modules live, relative to the repository root.
 *
 * Before the merge this was derivable — the layer was the package, so the directory was
 * `packages/<layer>/src`. It is not derivable any more, so it is written once here and read by the
 * command, the README test and the ledger check, because three walks that disagree about where a
 * layer is produce three different totals and only one of them is the one being published.
 */
export const LAYER_SOURCES: Readonly<Record<Layer, string>> = {
  core: 'packages/microglia/src',
  protocol: 'packages/microglia/src/protocol',
  evaluator: 'packages/microglia/src/evaluator',
  sql: 'packages/microglia/src/sql',
  eval: 'packages/microglia/src/eval',
  browser: 'packages/microglia/src/browser',
  node: 'packages/server/src',
  ui: 'packages/ui/src',
};

/**
 * Layers whose directory sits inside `core`'s.
 *
 * A recursive walk from the package root reaches all four, so the outermost walk is told to skip
 * them; without that, every module in them is counted twice — once under its own layer and once
 * under `core` — and the totals look plausible while being wrong.
 */
export const NESTED_LAYERS = ['protocol', 'evaluator', 'sql', 'eval', 'browser'] as const;

/**
 * The order dependencies may point in, lowest first.
 *
 * `protocol` is the base and `core` sits above it. That looks like a demotion of the package root and
 * is the opposite: until R296 the bottom of the graph was `kernel`, a directory that the published
 * surface called `/protocol` through a re-export, so the base of the library was reachable only around
 * the contract. Folding `kernel` into `protocol` put the domain model, the pure algorithms and the
 * publication gates in one directory, and that directory now imports nothing — which is the property
 * the old rank was trying to express with two names.
 */
const RANK: Readonly<Record<Layer, number>> = {
  protocol: 0,
  evaluator: 1,
  core: 2,
  sql: 3,
  eval: 4,
  browser: 4,
  // `ui` sits below `node` because the server produces the stream the presentation unit decodes: the
  // dependency is real and points one way, and a rank is a statement about allowed edges rather than about
  // importance. The two never import each other in the other direction, which is what `V73` proves.
  ui: 5,
  node: 6,
};

/**
 * The words that make a module scenario-bound.
 *
 * Chosen to be *unambiguous* rather than comprehensive. `query`, `schema`, `table` and `column` are
 * excluded even though they are SQL's vocabulary, because they are also the vocabulary of a memory
 * store, an artefact and a spreadsheet — counting them would flag `core/kernel` for saying "query
 * the journal" and the flag would be wrong, which is worse than not flagging. The strict list costs
 * recall and buys the only thing a gate needs: a failure that is never a false positive, because a
 * gate with false positives gets suppressed.
 */
export const SCENARIO_WORDS = ['sql', 'sqlite', 'nl2sql', 'text-to-sql', 'bird', 'm-schema'] as const;

/**
 * Modules that keep their scenario words and the reason they are not in `packages/sql`.
 *
 * Each one is a decision that stage 3 examined and declined to make, and each reason names the
 * *dependency* rather than the topic — "it mentions SQL" is not a reason to move a module, "it
 * depends on the artefact schema" is. A module that later loses that dependency should move, and
 * this table is where the reader can see that the question was asked.
 */
export const DEFERRALS: Readonly<Record<string, string>> = {
  'nl2charts-host-pack':
    'the host lane interpreter reads the string fields of an edit event and emits a scoped constraint; ' +
    'it opens no database and executes nothing',
  'cross-task-harm':
    'names the BIRD and ALFWorld benchmarks as task labels read from archived artefacts, so the ' +
    'cross-task exchange comparison can cite which projection each reading came from; it opens no ' +
    'database and executes no query',
  'memory-layer':
    'names cortex\'s SqliteStorage backend because the R313 driver imports that module; it opens no database and executes no SQL',
  'memory-lane-cortex-arm':
    'names cortex\'s SqliteStorage module as the storage the R377 memory arm opens for transcript memories; the file is the memory layer, not a query lane, and executes no SQL',
  // Eight modules landed here in the merge that collapsed six packages into one. They had always
  // imported the differ or the shape reader; what changed is the specifier — `@agentix-e/microglia-sql`
  // and `../sql/sql-diff.js` both contain the word — so a scan that read specifiers always saw them,
  // and the ledger that lacked them was stale rather than clean. Each reason below names what the
  // module does with the adapter, because "it imports the differ" is a claim a reader can check.
  corpus: 'imports `diffQueries` to describe how an edited answer differs from its predecessor; it holds no connection and executes nothing',
  'diff-corpus': 'the same differ over a pair of corpora; it reads two documents and computes a delta',
  'feature-overlap': 'takes the `QueryDelta` type from the differ so its features and the differ agree by construction, and computes no query',
  'gate-stability':
    'takes `GroundingMode` from the schema reader so a gate and the adapter cannot disagree about what ' +
    '"grounded" means; it opens nothing',
  'link-bind': 'links a table shape to the tokens of a question; the adapter supplies the shape, this module supplies the binding',
  'query-diff': 'joins the differ\'s description of an edit to the outcome that followed it; the statements are strings it carries, not statements it runs',
  referent: 'asks `sqlShapeOf` what a statement refers to so that a follow-up question can be resolved against it; it executes nothing',
  'reuse-ceiling':
    'asks `sqlShapeOf` for the columns a statement names, so the ceiling it reports uses the adapter\'s ' +
    'definition of a column rather than a second one',
  artefacts: 'names the dataset and split ids; typed by the loader rather than by SQL',
  'artifact-schema': 'declares a record field called `sql`; the schema is the protocol\'s, the column is a string',
  'artifact-pool':
    'carries the candidate\'s query through from the artefact into the pool reading; it parses a ' +
    'record and executes nothing',
  'content-signal':
    'compares the question\'s own words against a candidate\'s column names and literals; it reads ' +
    'strings and executes nothing',
  'pack-copy':
    'reads the statements a pack delivered and the gold query beside them; it asks two questions of ' +
    'those strings -- whether a denial names a construct the statement of record uses, and how far a ' +
    'sentence travelled -- and executes nothing',
  assertion:
    'scores a candidate against the assertions a model wrote for one question; the query it reads is ' +
    'a string the pool already recorded, and the arithmetic never opens a database',
  overlap:
    'measures how much of a question a pack\'s rendered text accounts for; it reads strings that were ' +
    'recorded before it ran and executes nothing',
  'bird-data': 'the dataset loader; opens SQLite to read a corpus rather than to answer a question',
  // Four modules from R304, where the server package stopped being HTTP glue and became the adapter
  // half. The word they carry is the language they write, not the task they serve — and the distinction
  // is the same one `bird-data` makes above.
  sql: 'the dialect-independent store: three tables for the control plane\'s rows and its log, driven by whatever connection the host passed in; it never sees a question, a schema or a column',
  sqlite: 'opens a `node:sqlite` handle for the tables it serves — the control plane\'s three or the storage contract\'s `kv`/`log`/`blob` — and closes it; the corpus it could read and the questions it never asks are the whole difference',
  // R564: the storage contract's default single-node backend, and the one module that names its file.
  server: 'names the default single-node file (`microglia.sqlite`) it hands to the storage adapter when the host supplies a directory instead of an adapter; the handle belongs to that adapter and this module executes nothing',
  pg: 'speaks the Postgres wire protocol for the same three tables; it renders placeholders and executes nothing a caller did not hand it',
  surface: 'names the `sqlite` adapter among six this package ships, so a host can find the factory it advertises; the description lists stores, not lanes',
  'bird-rows': 'the corpus row shapes, not a query',
  coupling: 'the scanner itself: it defines the word list, so it necessarily contains every word on it',
  'empty-result': 'classifies an empty attempt against the gold query by table set and value; it reads shapes and writes no statement',
  exemplars: 'renders a training row\'s stored query text beside its question; it executes nothing and holds no adapter',
  'content-audit':
    'reads the gold SQL recorded in a finished run only to name the tables, columns and literals a rule might mention; it opens no database and executes nothing',
  'gate-matrix': 'the matrix names the artefact it was rendered against; the dataset name is an argument, not a query',
  'harm-audit':
    'reads the two SQL strings and the execution flags recorded in a finished run to decide whether memory rewrote the answer; it opens no database and executes nothing',
  'gold-revision':
    'applies a published correction to the gold a run is scored against; the statements are labels it ' +
    'replaces as strings, and it opens no database',
  judge: 'the LLM judge\'s prompt and record name the artefact being judged',
  'lane-scope': 'decides which of the two lanes a dispatch buys; the lane names are the subject, not a query',
  plugin: 'the plugin contract\'s worked example is a host that returns SQL',
  pool:
    'the candidate record carries the query text so a selector can be priced against a pool already ' +
    'bought; it stores a string and executes nothing',
  reproduction: 'the reproduction config names the published BIRD cell and its M-Schema rendering',
  'retry-trigger': 'the retry vocabulary is made of execution facts — no query, an error, no rows — and it carries them into a prompt rather than executing anything',
  'rose-vec': 'the public adjudication set\'s record fields',
  selector: 'candidate selection over SQL strings; the selector is a policy, the strings are opaque',
  sota: 'the mixed lane module: prompt, arms and gate inputs still share a file',
  validity: 'one gate diffs two statements, and it imports the differ from `sql` rather than copying it',
  'value-correction':
    'compares the literals an attempt wrote against the values a column holds; it reads two strings and executes nothing',
  reconstruct:
    'writes the prompt that asks for one question of advice, and the prompt names what it forbids -- ' +
    'restating the notes, describing the tables, writing SQL; it opens no database and executes nothing',
  width:
    'the only scenario word in it is the `--bird` flag name, which is what every reading in this ' +
    'package calls "the artefact to read"; it parses three arguments and divides a difference of ' +
    'marks it was handed, and it opens nothing',
  'causal-experience-harness':
    'the generic decision combiner carries a domain-keyword deny-list (sql, nl2sql) only to refuse a ' +
    'coupled input at runtime; it reads three gate measurement views, composes dispositions and opens nothing',
  'falsification-write-gate':
    'the generic write gate carries a domain-keyword deny-list (sql, nl2sql) only to refuse a coupled ' +
    'input at runtime; it replays FGSE Eq.6-8 arithmetic over committed paired-win counts and opens nothing',
  'judge-variance-decomposition':
    'the generic judge-variance gate carries a domain-keyword deny-list (sql, nl2sql) only to refuse a ' +
    'coupled input at runtime; it decomposes MVP-protocol agreement arithmetic over a neutral demonstration ' +
    'matrix and opens nothing',
  'bounded-retention-gate':
    'the generic bounded-retention gate carries a domain-keyword deny-list (sql, nl2sql) only to refuse a ' +
    'coupled input at runtime; it scores domain-neutral memory features and evicts the lowest at capacity',
  'decision-critical-memory-gate':
    'the generic decision-critical gate carries a domain-keyword deny-list (sql, nl2sql) only to refuse a ' +
    'coupled input at runtime; it selects ledger fields by counterfactual action change and opens nothing',
  'scope-governance-gate':
    'the generic scope-governance gate carries a domain-keyword deny-list (sql, nl2sql) only to refuse a ' +
    'coupled input at runtime; it scores write-scope preservation and use-side evidence arithmetic over a ' +
    'neutral demonstration fixture and opens nothing',
  'rollback-repair-gate':
    'the generic rollback-repair gate carries a domain-keyword deny-list (sql, nl2sql) only to refuse a ' +
    'coupled input at runtime; it plans selective replay over provenance graphs and scores recovery ' +
    'arithmetic on a neutral demonstration fixture and opens nothing',
  'revocable-evidence-gate':
    'the generic revocable-evidence gate carries a domain-keyword deny-list (sql, nl2sql) only to refuse a ' +
    'coupled input at runtime; it replays keyed precedent revocation over a neutral demonstration fixture ' +
    'and opens nothing',
  'poison-utility-gate':
    'the generic poison-utility gate carries a domain-keyword deny-list (sql, nl2sql) only to refuse a ' +
    'coupled input at runtime; it replays screening, provenance ranking and bounded-occupancy arithmetic ' +
    'over a neutral demonstration fixture and opens nothing',
  'memory-interference-gate':
    'the generic memory-interference gate carries a domain-keyword deny-list (sql, nl2sql) only to refuse a ' +
    'coupled input at runtime; it replays relationship-specific interference arithmetic and a keyed read ' +
    'controller over a neutral demonstration fixture and opens nothing',
  'substrate-routing-gate':
    'the generic substrate-routing gate carries a domain-keyword deny-list (sql, nl2sql) only to refuse a ' +
    'coupled input at runtime; it replays reported memory-substrate tables and a budgeted read replay over a ' +
    'neutral demonstration fixture and opens nothing',
  'experience-rot-gate':
    'the generic experience-rot gate carries a domain-keyword deny-list (sql, nl2sql) only to refuse a ' +
    'coupled input at runtime; it replays silent interface-change arithmetic and a deterministic drift-policy ' +
    'demonstration over a neutral fixture and opens nothing',
  'evidence-link-gate':
    'the generic evidence-link gate carries a domain-keyword deny-list (sql, nl2sql) only to refuse a ' +
    'coupled input at runtime; it replays reported evidence-provenance tables and a deterministic descent ' +
    'policy replay over a neutral fixture and opens nothing',
  'anti-persistence-gate':
    'the generic anti-persistence gate carries a domain-keyword deny-list (sql, nl2sql) only to refuse a ' +
    'coupled input at runtime; it replays reported memory-update tables and a deterministic selector replay ' +
    'over neutral episodes and opens nothing',
  'robust-memory-gate':
    'the generic robust-memory gate carries a domain-keyword deny-list (sql, nl2sql) only to refuse a ' +
    'coupled input at runtime; it replays reported stale-vs-poison tables and a deterministic write-policy ' +
    'replay over neutral episodes and opens nothing',  'memory-lifecycle-gate':
    'the generic memory-lifecycle gate carries a domain-keyword deny-list (sql, nl2sql) only to refuse a ' +
    'coupled input at runtime; it replays reported persistence-execute-repair tables and a deterministic ' +
    'lifecycle replay over neutral episodes and opens nothing',
  'stale-retrieval-gate':
    'the generic stale-retrieval gate carries a domain-keyword deny-list (sql, nl2sql) only to refuse a ' +
    'coupled input at runtime; it replays reported stale-vs-current retrieval tables and a deterministic ' +
    'controlled-pair replay over neutral episodes and opens nothing',
  'memory-use-calibration-gate':
    'the generic memory-use calibration gate carries a domain-keyword deny-list (sql, nl2sql) only to ' +
    'refuse a coupled input at runtime; it replays reported memory-use calibration tables and a ' +
    'deterministic controlled-pair replay over neutral episodes and opens nothing',
  'speculation-contamination-gate':
    'the generic speculation-contamination gate carries a domain-keyword deny-list (sql, nl2sql) only ' +
    'to refuse a coupled input at runtime; it replays reported write-time evidence-classification ' +
    'tables and a deterministic staged-promotion replay over neutral episodes and opens nothing',
  'use-time-memory-hallucination-gate':
    'the generic use-time memory hallucination gate carries a domain-keyword deny-list (sql, nl2sql) only ' +
    'to refuse a coupled input at runtime; it replays reported text/edit/steering carrier tables and a ' +
    'deterministic adopt-restrain replay over neutral episodes and opens nothing',
  'operation-faithfulness-gate':
    'the generic operation-faithfulness gate carries a domain-keyword deny-list (sql, nl2sql) only ' +
    'to refuse a coupled input at runtime; it replays reported extraction, update and reject ' +
    'faithfulness tables and a deterministic per-axis credit replay over neutral operations and opens nothing',
  'speaker-relative-merge-gate':
    'the generic speaker-relative merge gate carries a domain-keyword deny-list (sql, nl2sql) only ' +
    'to refuse a coupled input at runtime; it replays reported census, primary, audit and cost tables ' +
    'and a deterministic keying replay over neutral episodes and opens nothing',
  'domain-guard':
    'the shared downstream-domain deny-list holds the scenario words in one place so generic gates ' +
    'can refuse a coupled input at runtime; it opens no database, runs no query and carries no domain logic',
};

/** One production module, as the walker found it. */
export type ModuleSource = {
  /** Repository-relative path, `packages/microglia/src/eval/sota.ts`. */
  readonly path: string;
  /** The package the module belongs to, parsed from the path. */
  readonly pkg: Layer;
  readonly source: string;
};

/**
 * Directories whose contents are not production code, by the repository's own definition.
 *
 * `__tests__` is the test suite, `bin` is the command layer and `bench` is the measurement harness;
 * none of the three is a module the library ships, so none of them belongs in the denominator of a
 * line count. This lives here rather than in the command because the README table is checked against
 * the same definition (`readme-layers.test.ts`), and two copies of a skip list is the drift this
 * file exists to catch.
 */
export const NON_PRODUCTION_DIRS: ReadonlySet<string> = new Set(['__tests__', 'bin', 'bench']);

/**
 * Whether a path is a production module.
 *
 * `index.ts` is a re-export surface and `.d.ts` is a declaration; neither contains a decision, so
 * counting their lines would make the table's denominator depend on how many subpaths a package
 * chose to expose.
 */
export function isProductionModulePath(path: string): boolean {
  if (!path.endsWith('.ts') || path.endsWith('.d.ts')) return false;
  const name = path.slice(path.lastIndexOf('/') + 1);
  return name !== 'index.ts';
}

/** What `general`, `adapter` and `deferred` mean is in the module comment; here they are a value. */
export type Verdict = 'adapter' | 'deferred' | 'general';

export type ModuleRow = {
  readonly pkg: Layer;
  readonly module: string;
  readonly path: string;
  readonly lines: number;
  /** Scenario words in code, after comments are removed. The enforced column. */
  readonly codeWords: readonly string[];
  /** Scenario words that appear only in comments. Published, never enforced. */
  readonly commentWords: readonly string[];
  readonly verdict: Verdict;
  /** Present exactly when `verdict` is `deferred`. */
  readonly reason: string | null;
};

/**
 * Whether a `/` at this point opens a regular expression rather than dividing.
 *
 * This is the one ambiguity a comment stripper cannot avoid, and it matters here for a concrete
 * reason: `lexicon.ts` contains `/^- "([^"]+)":/`, whose double quotes put a quote-tracking scanner
 * inside a string, from which it never recovers — it swallowed the module's remaining comments and
 * the first version of this file reported the module as SQL-coupled. The heuristic below is the
 * standard one: after a value (identifier, number, `)`, `]`) a slash divides; after an operator,
 * an opener or nothing at all it starts a regex.
 */
function opensRegex(previous: string | null): boolean {
  if (previous === null) return true;
  return !/[A-Za-z0-9_$)\]}]/.test(previous);
}

/**
 * The source with comments removed and everything else — strings, template literals and regular
 * expressions included — preserved byte for byte.
 *
 * One pass, one state, and the states are the point: a `/` inside a string is not a comment opener,
 * a quote inside a comment is not a string, a template literal can hold both, and a regex literal
 * can hold a quote. Getting this wrong in the permissive direction lets comments into the count; in
 * the strict direction it eats code after a `//` in a URL, and a module that loses half its body to
 * a stripper reads as general. Both failures happened here before this function was written.
 */
export function stripComments(source: string): string {
  const out: string[] = [];
  let index = 0;
  let quote: '"' | "'" | '`' | null = null;
  let previous: string | null = null;
  const push = (text: string): void => {
    out.push(text);
    for (let i = text.length - 1; i >= 0; i -= 1) {
      const char = text[i] as string;
      if (!/\s/.test(char)) {
        previous = char;
        return;
      }
    }
  };
  while (index < source.length) {
    const char = source[index] as string;
    if (quote !== null) {
      push(char);
      if (char === '\\') {
        const escaped = source[index + 1];
        if (escaped !== undefined) {
          push(escaped);
          index += 2;
          continue;
        }
        index += 1;
        continue;
      }
      if (char === quote) quote = null;
      index += 1;
      continue;
    }
    if (char === '"' || char === "'" || char === '`') {
      quote = char;
      push(char);
      index += 1;
      continue;
    }
    if (char === '/' && source[index + 1] === '/') {
      while (index < source.length && source[index] !== '\n') index += 1;
      continue;
    }
    if (char === '/' && source[index + 1] === '*') {
      index += 2;
      while (index < source.length && !(source[index] === '*' && source[index + 1] === '/')) index += 1;
      index += 2;
      continue;
    }
    if (char === '/' && opensRegex(previous)) {
      // A regex literal: copied verbatim, with `[...]` honoured so that `[/]` does not end it.
      push(char);
      index += 1;
      let inClass = false;
      while (index < source.length) {
        const inner = source[index] as string;
        if (inner === '\\') {
          const escaped = source[index + 1];
          push(inner);
          if (escaped !== undefined) push(escaped);
          index += 2;
          continue;
        }
        if (inner === '[') inClass = true;
        else if (inner === ']') inClass = false;
        else if (inner === '/' && !inClass) {
          push(inner);
          index += 1;
          break;
        }
        push(inner);
        index += 1;
      }
      while (index < source.length && /[a-z]/.test(source[index] as string)) {
        push(source[index] as string);
        index += 1;
      }
      continue;
    }
    push(char);
    index += 1;
  }
  return out.join('');
}

/**
 * Which scenario words a piece of text uses.
 *
 * `text-to-sql` is matched as a word, and the tokeniser keeps `-` inside a token so that
 * `text-to-sql` does not degrade into `text`, `to`, `sql` — which would double count the same
 * phrase and make the column incomparable between a hyphenated and a spaced spelling.
 */
export function wordsOf(text: string): ReadonlySet<string> {
  return new Set(text.toLowerCase().split(/[^a-z0-9-]+/).filter((word) => word !== ''));
}

/** The scenario words a piece of text uses, in the order the strict list declares. */
export function scenarioWords(text: string): readonly string[] {
  const words = wordsOf(text);
  return SCENARIO_WORDS.filter((word) => words.has(word));
}

/** The module name a path ends in, without the extension: `packages/microglia/src/eval/sql-exec.ts` → `sql-exec`. */
export function moduleNameOf(path: string): string {
  const file = path.slice(path.lastIndexOf('/') + 1);
  return file.endsWith('.ts') ? file.slice(0, -'.ts'.length) : file;
}

/**
 * One row per module: the counts, the verdict, and the reason when there is one.
 *
 * The verdict is derived rather than passed, so a row cannot disagree with the package it lives in.
 * A module in `packages/sql` is an adapter whether or not it happens to mention a database — the
 * package *is* the claim — and a module elsewhere is `deferred` only if it has a scenario word in
 * code **and** a written reason. A module with a word and no reason is `general` here and the gate
 * is what fails: the row reports what was found, the gate reports what it means.
 */
export function moduleRow(module: ModuleSource): ModuleRow {
  const code = stripComments(module.source);
  const codeWords = scenarioWords(code);
  // Words in the file but not in its code: they survive only inside comments. Derived by
  // subtraction rather than by a second stripper, because two strippers disagree eventually.
  const commentWords = scenarioWords(module.source).filter((word) => !codeWords.includes(word));
  const moduleName = moduleNameOf(module.path);
  const reason = DEFERRALS[moduleName] ?? null;
  const verdict: Verdict = module.pkg === 'sql'
    ? 'adapter'
    : codeWords.length > 0 && reason !== null
      ? 'deferred'
      : 'general';
  return {
    pkg: module.pkg,
    module: moduleName,
    path: module.path,
    lines: module.source === '' ? 0 : module.source.split('\n').length,
    codeWords,
    commentWords,
    verdict,
    reason: verdict === 'deferred' ? reason : null,
  };
}

/** Total lines, modules and adapter lines for one layer. */
export type LayerTotal = {
  readonly layer: Layer;
  /**
   * Modules in the layer, tests and re-export surfaces excluded by `productionModules()`.
   *
   * The name is spelled out here rather than left as `modules` because the README table's column is
   * literally *production modules*, and an alias that reads as "modules" invites the reading that
   * `__tests__` is in the denominator. Both fields carry the same number: `modules` is kept for every
   * existing caller, and this one is what the published table is checked against (`readme-layers.test.ts`).
   */
  readonly productionModules: number;
  readonly modules: number;
  readonly lines: number;
  readonly adapterLines: number;
  readonly deferredLines: number;
  /** Modules with at least one scenario word in code. The number the positioning text quotes. */
  readonly coupled: number;
};

export function layerTotals(rows: readonly ModuleRow[]): readonly LayerTotal[] {
  return LAYER_ORDER.map((layer) => {
    const mine = rows.filter((row) => row.pkg === layer);
    return {
      layer,
      productionModules: mine.length,
      modules: mine.length,
      lines: mine.reduce((total, row) => total + row.lines, 0),
      adapterLines: mine.filter((row) => row.verdict === 'adapter').reduce((total, row) => total + row.lines, 0),
      deferredLines: mine.filter((row) => row.verdict === 'deferred').reduce((total, row) => total + row.lines, 0),
      coupled: mine.filter((row) => row.codeWords.length > 0).length,
    };
  }).filter((total) => total.modules > 0);
}

/** One layer importing another, counted by the files that do it. */
export type ImportEdge = {
  readonly from: Layer;
  readonly to: Layer;
  readonly files: number;
  /** `true` when the edge points at a layer of equal or higher rank: a cycle waiting to happen. */
  readonly upward: boolean;
};

/**
 * Which layer a subpath of the SDK belongs to.
 *
 * The six layers used to be six packages, so the specifier named the layer. They are six directories
 * now, and two kinds of specifier reach them: a bare `@agentix-e/microglia/<subpath>` from outside the
 * package, and a relative `../<dir>/…` from inside it. Both are mapped here, from the same table, so a
 * directory rename breaks one place rather than two.
 */
const SUBPATH_LAYER: Readonly<Record<string, Layer>> = {
  '': 'core',
  protocol: 'protocol',
  evaluator: 'evaluator',
  sql: 'sql',
  eval: 'eval',
  browser: 'browser',
  capture: 'core',
  apply: 'core',
  distill: 'core',
  memory: 'core',
  transport: 'core',
  store: 'core',
  'control-plane': 'core',
};

/** The layer a repository-relative module path belongs to, or `undefined` for anything outside `packages/`. */
export function layerOfPath(path: string): Layer | undefined {
  if (path.startsWith('packages/server/src/')) return 'node';
  if (path.startsWith('packages/ui/src/')) return 'ui';
  const prefix = 'packages/microglia/src/';
  if (!path.startsWith(prefix)) return undefined;
  const head = path.slice(prefix.length).split('/')[0] as string;
  if (head === 'protocol' || head === 'evaluator' || head === 'sql' || head === 'eval' || head === 'browser') {
    return head;
  }
  return 'core';
}

/** Resolve `./` and `../` against a module's directory, without touching the filesystem. */
function resolveSpecifier(from: string, spec: string): string {
  const parts = from.split('/').slice(0, -1);
  for (const segment of spec.split('/')) {
    if (segment === '.' || segment === '') continue;
    if (segment === '..') parts.pop();
    else parts.push(segment);
  }
  return parts.join('/');
}

/**
 * Cross-layer imports, parsed from the two specifier shapes that can cross a layer boundary.
 *
 * A bare `@agentix-e/microglia/<subpath>` is read through `SUBPATH_LAYER`; a relative specifier is
 * resolved against the importing module's path and mapped through `layerOfPath`. The second shape is
 * new in the merge — before it, a relative import could not leave its package, so it was noise; now it
 * is the only way the five SDK layers reach each other, and a walker that ignored it would report a
 * clean ledger for a package that had grown a cycle.
 */
export function importEdges(sources: readonly ModuleSource[]): readonly ImportEdge[] {
  const counts = new Map<string, { from: Layer; to: Layer; files: number }>();
  for (const module of sources) {
    const targets = new Set<Layer>();
    // Comments are stripped first: a docstring that names a layer is an explanation, not an import.
    const text = stripComments(module.source);
    // `[a-z/-]`: the character class used to exclude `-`, so a hyphenated subpath did not match at all
    // and its edge was dropped — a walker reporting a clean ledger for a package that had just grown a
    // cross-layer import. `./control-plane` is the first hyphenated entry, and it is why this is a fix
    // rather than a note.
    for (const match of text.matchAll(/['"]@agentix-e\/microglia(-server|-ui)?(?:\/([a-z/-]+))?['"]/g)) {
      const server = match[1] === '-server';
      const presentation = match[1] === '-ui';
      const subpath = match[2] ?? '';
      const target = server ? 'node' : presentation ? 'ui' : SUBPATH_LAYER[subpath];
      if (target === undefined || target === module.pkg) continue;
      targets.add(target);
    }
    for (const match of text.matchAll(/['"](\.[^'"]*)['"]/g)) {
      const target = layerOfPath(resolveSpecifier(module.path, match[1] as string));
      if (target === undefined || target === module.pkg) continue;
      targets.add(target);
    }
    for (const target of targets) {
      const key = `${module.pkg}->${target}`;
      const existing = counts.get(key);
      if (existing === undefined) counts.set(key, { from: module.pkg, to: target, files: 1 });
      else counts.set(key, { ...existing, files: existing.files + 1 });
    }
  }
  return [...counts.values()]
    .map((edge) => ({ ...edge, upward: RANK[edge.to] >= RANK[edge.from] }))
    .sort((left, right) => `${left.from}->${left.to}`.localeCompare(`${right.from}->${right.to}`));
}

export type CouplingGate = {
  readonly id: string;
  readonly pass: boolean;
  readonly blocking: boolean;
  readonly detail: string;
};

/**
 * `V72` — every module with a scenario word in it is either an adapter or a deferred one with a reason.
 *
 * The failure this refuses is a module that slipped between two packages, which is the state the
 * repository was in before stage 3: the scenario was 11,764 lines with no line saying which of them
 * were the scenario. Silent omission again, and this time the omitted thing is a coupling nobody
 * decided on. The gate is also asked whether the walker emitted as many rows as it scanned, because
 * a table that is short for a filter's reason looks exactly like a table that is complete.
 */
export function totalityGate(input: {
  readonly scanned: number;
  readonly rows: readonly ModuleRow[];
}): CouplingGate {
  const unclassified = input.rows.filter(
    (row) => row.codeWords.length > 0 && row.pkg !== 'sql' && row.reason === null,
  );
  const reasons: string[] = [];
  if (input.rows.length === 0) reasons.push('the walk found no production modules');
  if (input.rows.length !== input.scanned) {
    reasons.push(`${String(input.scanned - input.rows.length)} scanned modules were not classified`);
  }
  if (unclassified.length > 0) {
    const first = unclassified[0] as ModuleRow;
    reasons.push(
      `${String(unclassified.length)} coupled modules have no verdict, first ${first.path} (${first.codeWords.join(', ')})`,
    );
  }
  return {
    id: 'V72-every-coupled-module-has-a-verdict',
    pass: reasons.length === 0,
    blocking: true,
    detail: reasons.length === 0
      ? `${String(input.rows.length)} modules, ${String(input.rows.filter((row) => row.verdict === 'deferred').length)} deferred with a reason`
      : reasons.join('; '),
  };
}

/**
 * `V73` — a package imports only downwards.
 *
 * `core ← protocol ← sql ← eval` is the design, and before stage 3 it was prose. A design that is
 * prose is one urgent patch away from being wrong: the first time a gate needs a SQL helper the
 * shortest path is an import in the other direction, and it compiles. So the edge list is checked,
 * not drawn — an edge to an equal or higher rank fails, and the gate names both ends.
 */
export function layerGate(edges: readonly ImportEdge[]): CouplingGate {
  const upward = edges.filter((edge) => edge.upward);
  return {
    id: 'V73-no-package-imports-upward',
    pass: upward.length === 0 && edges.length > 0,
    blocking: true,
    detail: edges.length === 0
      ? 'no package imports another, which cannot be true of this repository'
      : upward.length === 0
        ? `${String(edges.length)} edges, every one downwards`
        : `${String(upward.length)} upward, first ${(upward[0] as ImportEdge).from} -> ${(upward[0] as ImportEdge).to}`,
  };
}

/**
 * `V74` — `core` is the layer the positioning text promises: zero scenario words in code.
 *
 * This is the one sentence in the README that could be falsified without anyone noticing, because
 * nobody reads a library's internals to check a claim made about them. It is also the cheapest
 * sentence to falsify — one `import type` and a field name — so it is the one worth a gate. Comments
 * are excluded and published separately: `core`'s tests say `sql` because a scope string is free
 * text, and counting a test's prose as coupling would make the number about the fixtures.
 */
export function coreGate(rows: readonly ModuleRow[]): CouplingGate {
  const core = rows.filter((row) => row.pkg === 'core');
  const coupled = core.filter((row) => row.codeWords.length > 0);
  return {
    id: 'V74-core-is-scenario-free',
    pass: core.length > 0 && coupled.length === 0,
    blocking: true,
    detail: core.length === 0
      ? 'core has no production modules, so the claim is vacuous'
      : coupled.length === 0
        ? `${String(core.length)} core modules, zero scenario words in code`
        : `${String(coupled.length)} core modules name a scenario, first ${(coupled[0] as ModuleRow).path}`,
  };
}

/** The share of the repository's production lines that sit in a module with a scenario word in it. */
export function coupledShare(rows: readonly ModuleRow[]): number {
  const total = rows.reduce((sum, row) => sum + row.lines, 0);
  if (total === 0) return 0;
  const coupled = rows.filter((row) => row.codeWords.length > 0).reduce((sum, row) => sum + row.lines, 0);
  return round4(coupled / total);
}
