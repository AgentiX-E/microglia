/**
 * The catalogue: what a screen may contain, and what each part needs to say it.
 *
 * A generative UI has one security boundary and this is it. Whatever a producer writes — text, a model's
 * output, a host's plugin — a consumer renders only components that are listed here, with props that
 * match the types listed here. Anything else is not "rendered badly", it is not rendered: the catalogue
 * is the set of things the consumer has agreed to execute, and a component outside it has no renderer to
 * reach.
 *
 * Three design decisions are worth stating because each one has a plausible alternative:
 *
 *  1. **Props are positional in the line language.** `Metric("pass^1", 0.8333, 0.02)` binds label, value
 *     and uncertainty in the order this file declares them. Named props would make every line longer and
 *     the compiler would have to emit the names, which is the larger half of a JSON object with none of
 *     its readability. The cost is real and is paid by `version`: reordering a prop is a catalogue
 *     version change, because the same text means something different afterwards.
 *  2. **`children` is a shape, not a prop.** A component either takes child names or it does not, and a
 *     prop whose type is "list of nodes" would tell a renderer nothing about whether it may have
 *     grandchildren. The flag is what lets a resolver reject `CardHeader(["a"])` without knowing what a
 *     `CardHeader` means.
 *  3. **No `zod`.** A props table is a name and one of four kinds; validating it is a loop, and a schema
 *     library would add eleven kilobytes to a package whose whole promise is that a host can delete it.
 *     The four kinds are closed on purpose: a fifth one is the moment to reconsider this decision, which
 *     is why it is stated rather than implied.
 */
import type { Json } from '@agentix-e/microglia/protocol';

/** The four kinds a prop may have. Closed, and closed on purpose — see the file comment. */
export type PropKind = 'string' | 'number' | 'verdict';

export type ComponentSpec = {
  /** The name a line uses: `Metric`, not `metric`. Capitalised so a component is visibly not a node name. */
  readonly name: string;
  /** Prop names in positional order. The order is part of the catalogue version. */
  readonly props: Readonly<Record<string, PropKind>>;
  /** Whether this component takes a list of child names. */
  readonly children: boolean;
};

export type Catalog = {
  readonly version: string;
  readonly components: readonly ComponentSpec[];
};

/**
 * The four components a cycle report is drawn with.
 *
 * This is deliberately the smallest set that can draw the report a control plane already produces:
 * a frame, a heading, one number with its uncertainty, and the verdict. A fifth component is a product
 * decision — a chart, a table, a diff view — and arrives with a catalogue version, not with a commit
 * that quietly widens what a renderer will execute.
 */
export const CATALOG: Catalog = {
  version: 'catalog/1',
  components: [
    { name: 'Card', props: {}, children: true },
    { name: 'CardHeader', props: { title: 'string', subtitle: 'string' }, children: false },
    {
      name: 'Metric',
      props: { label: 'string', value: 'number', uncertainty: 'number' },
      children: false,
    },
    { name: 'GateBadge', props: { verdict: 'verdict', reason: 'string' }, children: false },
  ],
};

/** The four verdicts a `GateBadge` may show. Kept here so a badge cannot display a fifth word. */
export const BADGE_VERDICTS = ['PASS', 'IMPROVEMENT', 'REGRESSION', 'INCONCLUSIVE'] as const;

export type BadgeVerdict = (typeof BADGE_VERDICTS)[number];

export function isBadgeVerdict(value: Json): value is BadgeVerdict {
  return typeof value === 'string' && (BADGE_VERDICTS as readonly string[]).includes(value);
}

export function specOf(catalog: Catalog, name: string): ComponentSpec | undefined {
  return catalog.components.find((spec) => spec.name === name);
}

/**
 * What a consumer can draw, given what it offered to draw.
 *
 * A negotiation is an intersection and a list of what fell out of it, never a rejection. A client that
 * cannot draw a chart should still be able to ask for a report and receive the parts it can draw: the
 * alternative — refuse the whole stream — turns "your renderer is one version behind" into "you see
 * nothing", which is the failure mode that makes people hard-code the older version and stop upgrading.
 */
export type Negotiation = {
  readonly version: string;
  readonly agreed: readonly string[];
  readonly missing: readonly string[];
  /** True when every component in the catalogue was agreed, i.e. the client is current. */
  readonly complete: boolean;
};

export function negotiate(catalog: Catalog, offered: readonly string[]): Negotiation {
  const agreed = catalog.components
    .map((spec) => spec.name)
    .filter((name) => offered.includes(name));
  const missing = catalog.components
    .map((spec) => spec.name)
    .filter((name) => !offered.includes(name));
  return {
    version: catalog.version,
    agreed,
    missing,
    complete: missing.length === 0,
  };
}

/** Why a set of arguments cannot be bound to a component. `null` when they can. */
export type PropProblem =
  | { readonly kind: 'unknown-component'; readonly component: string }
  | { readonly kind: 'arity'; readonly component: string; readonly expected: number; readonly got: number }
  | { readonly kind: 'children'; readonly component: string; readonly takes: boolean; readonly got: boolean }
  | {
      readonly kind: 'type';
      readonly component: string;
      readonly prop: string;
      readonly expected: PropKind;
      readonly got: string;
    }
  | {
      readonly kind: 'value';
      readonly component: string;
      readonly prop: string;
      readonly reason: string;
    };

/** The JSON type name of a value, for a message a reader can act on. */
export function typeNameOf(value: Json): string {
  if (value === null) return 'null';
  if (Array.isArray(value)) return 'array';
  return typeof value;
}

/**
 * Bind positional arguments to a spec, and say precisely what is wrong when they do not bind.
 *
 * Every branch returns a described problem rather than throwing, because the caller that needs this most
 * is a renderer looking at a stream it did not produce: it must be able to report "line 4 wants three
 * arguments and got two" to whoever wrote that line, and a thrown string loses the component name.
 */
export function bindProps(
  catalog: Catalog,
  component: string,
  args: readonly Json[],
  hasChildren: boolean,
): { readonly ok: true; readonly props: Readonly<Record<string, Json>> } | { readonly ok: false; readonly problem: PropProblem } {
  const spec = specOf(catalog, component);
  if (spec === undefined) return { ok: false, problem: { kind: 'unknown-component', component } };
  if (spec.children !== hasChildren) {
    return {
      ok: false,
      problem: { kind: 'children', component, takes: spec.children, got: hasChildren },
    };
  }
  const names = Object.keys(spec.props);
  if (names.length !== args.length) {
    return {
      ok: false,
      problem: { kind: 'arity', component, expected: names.length, got: args.length },
    };
  }
  const props: Record<string, Json> = {};
  for (const [index, name] of names.entries()) {
    const kind = spec.props[name] as PropKind;
    const value = args[index] as Json;
    const actual = typeNameOf(value);
    if (kind === 'verdict') {
      if (!isBadgeVerdict(value)) {
        return {
          ok: false,
          problem: {
            kind: 'value',
            component,
            prop: name,
            reason: `expected one of ${BADGE_VERDICTS.join(', ')}, got ${JSON.stringify(value)}`,
          },
        };
      }
    } else if (actual !== kind) {
      return { ok: false, problem: { kind: 'type', component, prop: name, expected: kind, got: actual } };
    }
    props[name] = value;
  }
  return { ok: true, props };
}

/** A problem as one English sentence. The renderer reports these; it never invents a replacement. */
export function describeProblem(problem: PropProblem): string {
  switch (problem.kind) {
    case 'unknown-component':
      return `${problem.component} is not in the catalogue`;
    case 'arity':
      return `${problem.component} takes ${String(problem.expected)} props, got ${String(problem.got)}`;
    case 'children':
      return problem.takes
        ? `${problem.component} takes child names and none were given`
        : `${problem.component} takes no children`;
    case 'type':
      return `${problem.component}.${problem.prop} is a ${problem.expected}, got ${problem.got}`;
    case 'value':
      return `${problem.component}.${problem.prop}: ${problem.reason}`;
  }
}
