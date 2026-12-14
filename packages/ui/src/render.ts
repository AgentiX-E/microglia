/**
 * Two renderers, one screen.
 *
 * A report reaches a screen by one of two routes. The **bundled** route reads the facts directly: the
 * renderer knows a cycle has a title, a pass rate and a verdict, and builds the three nodes from them. The
 * **custom** route reads four lines of text and resolves them against the catalogue. Both routes end in the
 * same tree, and `sameTree` is the assertion that they do.
 *
 * That assertion is worth more than it looks. If the two agree, the text is a *lossless* encoding of the
 * screen — which is what lets a host's own renderer, a terminal, or a transcript in a code review show the
 * same thing as a bundled front end. If they ever disagree, the text lost something, and the honest
 * response is to widen the text rather than to hide the divergence behind a tolerance.
 *
 * What the bundled route must *not* do is read the lines. Two renderers that both read the text are one
 * renderer with two names, and a test comparing them would pass no matter what the text said. The only
 * input the two routes share is the facts.
 */
import { canonicalize } from '@agentix-e/microglia/protocol';
import type { Json } from '@agentix-e/microglia/protocol';
import {
  bindProps,
  describeProblem,
  type BadgeVerdict,
  type Catalog,
  CATALOG,
} from './catalog.js';
import {
  compileOpenUi,
  describeResolveFailure,
  parseOpenUi,
  resolveOpenUi,
  type NamedNode,
  type UiNode,
} from './openui.js';

/**
 * Everything the screen shows, and nothing else.
 *
 * This is the seam between "what happened" and "what is drawn": a cycle report carries a policy, a
 * sequence number and a timestamp that no screen shows, and this type drops them. Keeping the seam here
 * rather than passing a `CycleReport` into the renderer is what makes the presentation layer ignorant of
 * the control plane — it can draw a report from a fixture, a replayed log or a test without a plane.
 */
export type ReportFacts = {
  readonly title: string;
  readonly subtitle: string;
  readonly metricLabel: string;
  /** The reading, already rounded to the precision the screen shows. */
  readonly value: number;
  /** The half-width of the interval, already rounded. */
  readonly uncertainty: number;
  readonly verdict: BadgeVerdict;
  readonly reason: string;
};

/** Four decimal places: finer than a pass rate is measured, coarser than a float's noise. */
export function round4(value: number): number {
  return Math.round(value * 10_000) / 10_000;
}

/** The tree a bundled renderer draws, with the names a line will use for each node. */
export function bundledNodes(facts: ReportFacts): readonly NamedNode[] {
  const header: UiNode = {
    component: 'CardHeader',
    props: { title: facts.title, subtitle: facts.subtitle },
    children: [],
  };
  const metric: UiNode = {
    component: 'Metric',
    props: {
      label: facts.metricLabel,
      value: round4(facts.value),
      uncertainty: round4(facts.uncertainty),
    },
    children: [],
  };
  const gate: UiNode = {
    component: 'GateBadge',
    props: { verdict: facts.verdict, reason: facts.reason },
    children: [],
  };
  const root: UiNode = {
    component: 'Card',
    props: {},
    children: [header, metric, gate],
  };
  return [
    { name: 'root', node: root },
    { name: 'header', node: header },
    { name: 'metric', node: metric },
    { name: 'gate', node: gate },
  ];
}

/** The four lines. Root first, because a skeleton needs the frame before the contents. */
export function reportLines(facts: ReportFacts): readonly string[] {
  return compileOpenUi(bundledNodes(facts));
}

/** The tree a custom renderer draws — from the text alone. */
export type CustomRender = {
  readonly root: UiNode | null;
  readonly lines: readonly string[];
  readonly problems: readonly string[];
};

export function renderLines(lines: readonly string[], catalog: Catalog = CATALOG): CustomRender {
  const parsed = parseOpenUi(lines);
  const problems: string[] = parsed.failures.map(
    (failure) => `line ${String(failure.line)}: ${failure.message}`,
  );
  const resolved = resolveOpenUi(parsed.statements, (statement) => {
    const bound = bindProps(catalog, statement.component, statement.args, statement.children !== null);
    if (!bound.ok) return { message: describeProblem(bound.problem) };
    return {
      node: { component: statement.component, props: bound.props, children: [] },
    };
  });
  problems.push(...resolved.failures.map(describeResolveFailure));
  return { root: resolved.root, lines, problems };
}

/** The same tree, as JSON, so two of them can be compared without depending on key order. */
export function toJson(node: UiNode): Json {
  return {
    component: node.component,
    props: node.props as Json,
    children: node.children.map(toJson),
  };
}

/**
 * Whether two trees draw the same screen.
 *
 * Canonical JSON rather than `toEqual`: the comparison that matters is over the *content*, and two trees
 * that differ only in the order a renderer happened to insert its keys are the same screen. This is the
 * one place where normalising is right — a receipt is compared as bytes because a key order change there
 * means a serialiser changed, and a tree is compared canonically because a renderer's insertion order is
 * not part of what it drew.
 */
export function sameTree(left: UiNode | null, right: UiNode | null): boolean {
  if (left === null || right === null) return left === right;
  return canonicalize(toJson(left)) === canonicalize(toJson(right));
}
