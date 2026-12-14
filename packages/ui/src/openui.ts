/**
 * The line language a report is written in: one node per line, references before the nodes they name.
 *
 * Why a text language at all, when the events already carry a state snapshot? Because there are two
 * consumers with different capabilities and one of them speaks text. A host's own renderer, a terminal,
 * a diff view, a transcript someone pastes into a review — all of them can read four lines, and none of
 * them can read a `STATE_SNAPSHOT`. The text is therefore not a summary of the state; it is a *second
 * encoding of the same screen*, and the test that matters is that the two encodings draw the same tree.
 *
 * Forward references are the reason the format is line-oriented rather than a nested tree. `root = Card([
 * "header", "metric", "gate"])` names three nodes that do not exist yet, so a renderer can draw the frame
 * first and fill the slots as the lines arrive — which is exactly what a skeleton screen is, without a
 * second mechanism for producing one.
 *
 * The grammar is intentionally small: an assignment, a capitalised component name, and arguments that are
 * strings, finite numbers, booleans, `null`, or a bracketed list of node names. No nesting, no expressions,
 * no interpolation. Every extension of this grammar is a place where "render text" becomes "execute
 * text", and the catalogue's whole argument is that text is data.
 */
import type { Json } from '@agentix-e/microglia/protocol';

/** A screen as a tree. `props` holds only what the catalogue declared; `children` is the shape flag. */
export type UiNode = {
  readonly component: string;
  readonly props: Readonly<Record<string, Json>>;
  readonly children: readonly UiNode[];
};

/** A node with the name a line will use for it. The root is always first. */
export type NamedNode = {
  readonly name: string;
  readonly node: UiNode;
};

export type Statement = {
  /** 1-based, so a failure can name the line a reader counted to. */
  readonly line: number;
  readonly name: string;
  readonly component: string;
  readonly args: readonly Json[];
  /** Child names for a component that takes them; `null` for one that does not. */
  readonly children: readonly string[] | null;
};

export type LineFailure = {
  readonly line: number;
  readonly message: string;
};

const NAME = /^[A-Za-z][A-Za-z0-9_]*$/;
const COMPONENT = /^[A-Z][A-Za-z0-9]*$/;

/**
 * Serialise a tree to lines, root first.
 *
 * The input is `NamedNode[]` rather than `UiNode` because the names are a rendering decision, not a tree
 * property: the same tree drawn as a report calls its children `header`, `metric` and `gate`, and the
 * same tree drawn as a diff might call them `before` and `after`. A compiler that invented names would
 * force every consumer to read the ones it invented.
 */
export function compileOpenUi(named: readonly NamedNode[]): readonly string[] {
  if (named.length === 0) return [];
  // Identity, not shape: two `CardHeader`s with the same text are two nodes, and a child list that named
  // the wrong one would still typecheck. A child that was not registered throws rather than receiving a
  // generated name, because a generated name is a line that reads correctly and points at nothing.
  const nameOf = new Map<UiNode, string>();
  for (const entry of named) nameOf.set(entry.node, entry.name);
  const nameOfChild = (parent: NamedNode, child: UiNode): string => {
    const name = nameOf.get(child);
    if (name === undefined) {
      throw new TypeError(`a child of ${parent.name} was not given a name`);
    }
    return name;
  };
  return named.map((entry) => {
    if (entry.node.children.length === 0) {
      const args = Object.values(entry.node.props).map(renderArg);
      return `${entry.name} = ${entry.node.component}(${args.join(', ')})`;
    }
    const children = entry.node.children.map((child) => nameOfChild(entry, child));
    return `${entry.name} = ${entry.node.component}([${children
      .map((name) => JSON.stringify(name))
      .join(', ')}])`;
  });
}
function renderArg(value: Json): string {
  if (typeof value === 'string') return JSON.stringify(value);
  if (value === null) return 'null';
  if (Array.isArray(value)) return `[${value.map(renderArg).join(', ')}]`;
  if (typeof value === 'object') {
    // Objects are not in the grammar. Reaching here means a tree carried a prop the catalogue does not
    // describe, and a line that cannot express it must fail rather than print `[object Object]`.
    throw new TypeError('a line argument cannot be an object');
  }
  return String(value);
}

/** Parse lines back into statements, collecting failures instead of stopping at the first one. */
export function parseOpenUi(lines: readonly string[]): {
  readonly statements: readonly Statement[];
  readonly failures: readonly LineFailure[];
} {
  const statements: Statement[] = [];
  const failures: LineFailure[] = [];
  for (const [index, raw] of lines.entries()) {
    const line = index + 1;
    const text = raw.trim();
    if (text === '') {
      failures.push({ line, message: 'empty line' });
      continue;
    }
    try {
      statements.push(parseLine(line, text));
    } catch (error) {
      // `parseLine` throws `Error` and `JSON.parse` throws `SyntaxError`; both carry a message, and a third
      // shape would be a bug in this file rather than a case to handle.
      failures.push({ line, message: (error as Error).message });
    }
  }
  return { statements, failures };
}

function parseLine(line: number, text: string): Statement {
  const equals = text.indexOf('=');
  if (equals < 0) throw new Error('a line is `name = Component(...)`');
  const name = text.slice(0, equals).trim();
  if (!NAME.test(name)) throw new Error(`${JSON.stringify(name)} is not a node name`);
  const rest = text.slice(equals + 1).trim();
  const open = rest.indexOf('(');
  if (open < 1 || !rest.endsWith(')')) throw new Error('a line is `name = Component(...)`');
  const component = rest.slice(0, open).trim();
  if (!COMPONENT.test(component)) {
    throw new Error(`${JSON.stringify(component)} is not a component name`);
  }
  const inner = rest.slice(open + 1, -1).trim();
  if (inner === '') return { line, name, component, args: [], children: null };
  const items = splitTopLevel(inner);
  if (items.length === 1 && (items[0] as string).startsWith('[')) {
    return { line, name, component, args: [], children: parseNames(line, items[0] as string) };
  }
  return { line, name, component, children: null, args: items.map((item) => parseArg(line, item)) };
}

/**
 * Split on commas that are not inside brackets or quotes.
 *
 * A regex would be shorter and would split `["a, b"]` into two names, which is the kind of bug that only
 * appears in a title with a comma in it.
 */
function splitTopLevel(text: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let quoted = false;
  let start = 0;
  for (const [index, character] of [...text].entries()) {
    if (quoted) {
      if (character === '"') quoted = false;
    } else if (character === '"') {
      quoted = true;
    } else if (character === '[') {
      depth += 1;
    } else if (character === ']') {
      depth -= 1;
    } else if (character === ',' && depth === 0) {
      parts.push(text.slice(start, index));
      start = index + 1;
    }
  }
  parts.push(text.slice(start));
  return parts.map((part) => part.trim());
}

function parseNames(line: number, text: string): readonly string[] {
  if (!text.endsWith(']')) throw new Error('a child list is `["a", "b"]`');
  const inner = text.slice(1, -1).trim();
  if (inner === '') return [];
  return splitTopLevel(inner).map((item) => {
    const value = parseArg(line, item);
    if (typeof value !== 'string') throw new Error('a child list holds names, not values');
    if (!NAME.test(value)) throw new Error(`${JSON.stringify(value)} is not a node name`);
    return value;
  });
}

function parseArg(line: number, text: string): Json {
  if (text.startsWith('"')) {
    if (!text.endsWith('"') || text.length < 2) throw new Error('unterminated string');
    // `JSON.parse` is the string decoder, not a general evaluator: it either returns a string or throws, and a
    // `typeof` guard after it would be a branch no input can reach. Its `SyntaxError` is caught by the caller,
    // which is the one place that knows the line number.
    return JSON.parse(text) as Json;
  }
  if (text === 'null') return null;
  if (text === 'true') return true;
  if (text === 'false') return false;
  if (text.startsWith('[')) return parseNames(line, text) as unknown as Json;
  const number = Number(text);
  if (text === '' || Number.isNaN(number) || !Number.isFinite(number)) {
    throw new Error(`${JSON.stringify(text)} is not an argument`);
  }
  return number;
}

export type ResolveFailure =
  | { readonly kind: 'duplicate'; readonly name: string; readonly line: number }
  | { readonly kind: 'missing-root' }
  | { readonly kind: 'dangling'; readonly from: string; readonly name: string }
  | { readonly kind: 'cycle'; readonly path: readonly string[] }
  | { readonly kind: 'unused'; readonly name: string }
  | { readonly kind: 'bind'; readonly name: string; readonly message: string };

export type Resolved = {
  readonly root: UiNode | null;
  readonly failures: readonly ResolveFailure[];
};

/**
 * Turn statements into a tree, and refuse the four shapes that are always a bug.
 *
 * `binder` is passed in rather than imported so that this file stays a parser: it knows about names,
 * references and cycles, and it does not know what a `Metric` requires. The catalogue owns that, and the
 * two failures it reports arrive here as `bind` with its own sentence.
 */
export function resolveOpenUi(
  statements: readonly Statement[],
  binder: (statement: Statement) => { readonly node: UiNode } | { readonly message: string },
): Resolved {
  const failures: ResolveFailure[] = [];
  const byName = new Map<string, Statement>();
  for (const statement of statements) {
    if (byName.has(statement.name)) {
      failures.push({ kind: 'duplicate', name: statement.name, line: statement.line });
      continue;
    }
    byName.set(statement.name, statement);
  }
  const root = byName.get('root');
  if (root === undefined) {
    failures.push({ kind: 'missing-root' });
    return { root: null, failures };
  }

  const built = new Map<string, UiNode>();
  const visiting: string[] = [];
  // `visited` rather than `built`: a name that was reached and failed is not an orphan, and reporting it as
  // one would put a second, wrong sentence next to the real failure.
  const visited = new Set<string>();

  const build = (name: string): UiNode | null => {
    visited.add(name);
    const done = built.get(name);
    if (done !== undefined) return done;
    if (visiting.includes(name)) {
      failures.push({ kind: 'cycle', path: [...visiting, name] });
      return null;
    }
    const statement = byName.get(name);
    if (statement === undefined) {
      // `build` always pushes the name it is resolving before it looks it up, so the stack is never empty here.
      failures.push({ kind: 'dangling', from: visiting[visiting.length - 1] as string, name });
      return null;
    }
    visiting.push(name);
    // The parent is checked first and its children are still walked when it fails: a report that stops at the
    // first bad node makes a reader fix one line per run, and the lines below it are usually wrong for the
    // same reason. Collecting both is what turns "line 4 is bad" into "your props table changed".
    const checked = binder(statement);
    const bound = 'message' in checked ? null : checked;
    if ('message' in checked) failures.push({ kind: 'bind', name, message: checked.message });
    const children: UiNode[] = [];
    let intact = true;
    for (const child of statement.children ?? []) {
      const node = build(child);
      if (node === null) intact = false;
      else children.push(node);
    }
    visiting.pop();
    if (bound === null || !intact) return null;
    const node: UiNode =
      statement.children === null ? bound.node : { ...bound.node, children };
    built.set(name, node);
    return node;
  };

  const result = build('root');
  for (const name of byName.keys()) {
    if (name !== 'root' && !visited.has(name)) {
      // A statement nobody reaches is a line that draws nothing: either the root forgot a child or the line
      // is left over from an earlier revision, and both are worth a failure rather than a shrug.
      failures.push({ kind: 'unused', name });
    }
  }
  return { root: result, failures };
}

export function describeResolveFailure(failure: ResolveFailure): string {
  switch (failure.kind) {
    case 'duplicate':
      return `${failure.name} is defined twice (line ${String(failure.line)})`;
    case 'missing-root':
      return 'no `root` line';
    case 'dangling':
      return `${failure.from} names ${failure.name}, which no line defines`;
    case 'cycle':
      return `a cycle: ${failure.path.join(' -> ')}`;
    case 'unused':
      return `${failure.name} is defined and never drawn`;
    case 'bind':
      return `${failure.name}: ${failure.message}`;
  }
}
