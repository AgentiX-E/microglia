/**
 * A2UI v0.9 JSON: the same screen, written for a renderer that speaks A2UI.
 *
 * Two message kinds are enough for the screen this library draws: `createSurface` opens the surface and
 * `updateComponents` carries the components as a flat adjacency list keyed by id. The v0.8 shape (nested
 * `component: {Text: {...}}` wrappers, a separate `beginRendering`) is not emitted: this package was
 * written against v0.9 from the start, and supporting a deprecated envelope would double the decoder for a
 * format nothing here produces.
 *
 * ## Why the catalogue id is a URN
 *
 * `catalogId` names the component catalogue a surface was drawn with. The A2UI basic catalog has its own
 * expressions and bindings; this library's catalogue is four components with positional props, and claiming
 * the basic catalogue would tell a client to interpret `Metric` as something it is not. The URN says "this
 * catalogue, by the version this package ships" without pointing at a file that does not exist.
 *
 * ## Why the round trip is the test
 *
 * A second encoding of the same tree is a second place for two trees to disagree. `fromA2ui` is a decoder,
 * not a renderer: it validates every component against the catalogue (the same boundary the line language
 * runs through), refuses unknown props and unknown components, and returns a `UiNode` tree. The assertion
 * that matters is `sameTree(node, fromA2ui(toA2ui(node)).root)` — if the transformation dropped a prop or
 * reordered children, the two trees would differ and a test would say so.
 *
 * Props are flat on the component object, per v0.9: `{id, component: 'Metric', label, value, uncertainty}`.
 * `children` is a list of ids, and the root is named `root` by the v0.9 convention regardless of the name
 * the line language gave it — children never reference the root, so renaming it is free.
 */
import type { Json } from '@agentix-e/microglia/protocol';
import {
  CATALOG,
  bindProps,
  describeProblem,
  specOf,
  type Catalog,
  type ComponentSpec,
} from './catalog.js';
import type { NamedNode, UiNode } from './openui.js';

export const A2UI_VERSION = 'v0.9';
export const A2UI_CATALOG_ID = 'urn:microglia:catalog:1';

/** One component as v0.9 writes it: id, component name, flat props, optional child ids. */
export type A2uiComponentEntry = {
  readonly id: string;
  readonly component: string;
  readonly children?: readonly string[];
  readonly [prop: string]: Json | readonly string[] | undefined;
};

export type A2uiCreateSurface = {
  readonly version: typeof A2UI_VERSION;
  readonly createSurface: { readonly surfaceId: string; readonly catalogId: string };
};

export type A2uiUpdateComponents = {
  readonly version: typeof A2UI_VERSION;
  readonly updateComponents: {
    readonly surfaceId: string;
    readonly components: readonly A2uiComponentEntry[];
  };
};

export type A2uiMessage = A2uiCreateSurface | A2uiUpdateComponents;

/** The envelope keys a prop may not shadow; a prop with one of these names would overwrite the message. */
const RESERVED = ['id', 'component', 'children'] as const;

/**
 * Encode a named tree as the two A2UI messages.
 *
 * The names are the line language's, except the root, which becomes `root`: v0.9 finds the tree's root by
 * that id and nothing references the root as a child.
 */
export function toA2ui(named: readonly NamedNode[], surfaceId: string): readonly A2uiMessage[] {
  if (named.length === 0) throw new RangeError('a surface has at least one node');
  const ids = new Map<UiNode, string>();
  const seen = new Set<string>();
  const entries = named.map((entry, index) => {
    const id = index === 0 ? 'root' : entry.name;
    if (seen.has(id)) throw new RangeError(`two components would share the id '${id}'`);
    seen.add(id);
    ids.set(entry.node, id);
    return { entry, id };
  });

  const components = entries.map(({ entry, id }): A2uiComponentEntry => {
    for (const reserved of RESERVED) {
      if (reserved in entry.node.props) {
        throw new TypeError(`a prop named '${reserved}' collides with the A2UI component envelope`);
      }
    }
    const childIds = entry.node.children.map((child) => {
      const childId = ids.get(child);
      if (childId === undefined) throw new TypeError(`a child of ${entry.name} was not given a name`);
      return childId;
    });
    return {
      id,
      component: entry.node.component,
      ...entry.node.props,
      ...(childIds.length === 0 ? {} : { children: childIds }),
    };
  });

  return [
    { version: A2UI_VERSION, createSurface: { surfaceId, catalogId: A2UI_CATALOG_ID } },
    { version: A2UI_VERSION, updateComponents: { surfaceId, components } },
  ];
}

/** The messages as JSON Lines, one message per line — the on-the-wire form A2UI streams. */
export function toA2uiJsonl(named: readonly NamedNode[], surfaceId: string): string {
  return toA2ui(named, surfaceId)
    .map((message) => JSON.stringify(message))
    .join('\n');
}

export type A2uiDecoded = {
  readonly surfaceId: string | null;
  readonly root: UiNode | null;
  readonly problems: readonly string[];
};

/**
 * Read A2UI messages back into a tree, validating every component against the catalogue.
 *
 * Problems are collected in the order they were met and building continues where it can: a surface with one
 * bad prop still reports every other bad prop, and a child that failed to build is left out of its parent's
 * children rather than producing a half-built node.
 */
export function fromA2ui(messages: readonly A2uiMessage[], catalog: Catalog = CATALOG): A2uiDecoded {
  const problems: string[] = [];
  let surfaceId: string | null = null;
  const components = new Map<string, A2uiComponentEntry>();

  for (const message of messages) {
    if ('createSurface' in message) {
      if (surfaceId !== null) problems.push('a second createSurface; a surface has one');
      surfaceId = message.createSurface.surfaceId;
      continue;
    }
    if (message.updateComponents.surfaceId !== surfaceId) {
      problems.push(`updateComponents names ${message.updateComponents.surfaceId}, not this surface`);
    }
    for (const entry of message.updateComponents.components) {
      if (components.has(entry.id)) problems.push(`component ${entry.id} is defined twice`);
      else components.set(entry.id, entry);
    }
  }

  const building = new Set<string>();

  function build(id: string): UiNode | null {
    const entry = components.get(id);
    if (entry === undefined) {
      problems.push(`component ${id} is not defined`);
      return null;
    }
    if (building.has(id)) {
      problems.push(`component ${id} is its own descendant`);
      return null;
    }
    const spec = specOf(catalog, entry.component);
    if (spec === undefined) {
      problems.push(`${entry.component} is not in the catalogue`);
      return null;
    }
    building.add(id);
    const node = resolve(entry, spec);
    building.delete(id);
    return node;
  }

  function resolve(entry: A2uiComponentEntry, spec: ComponentSpec): UiNode | null {
    const args: Json[] = [];
    for (const name of Object.keys(spec.props)) {
      const value = entry[name];
      if (value === undefined) {
        problems.push(`${entry.component} carries no ${name}`);
        return null;
      }
      args.push(value as Json);
    }
    for (const key of Object.keys(entry)) {
      if (key === 'id' || key === 'component' || key === 'children') continue;
      if (!(key in spec.props)) {
        problems.push(`${entry.component} carries unknown prop ${key}`);
        return null;
      }
    }
    const children = entry.children;
    const bound = bindProps(catalog, entry.component, args, children !== undefined);
    if (!bound.ok) {
      problems.push(describeProblem(bound.problem));
      return null;
    }
    const childNodes: UiNode[] = [];
    for (const childId of children ?? []) {
      const child = build(childId);
      if (child !== null) childNodes.push(child);
    }
    return { component: entry.component, props: bound.props, children: childNodes };
  }

  if (!components.has('root')) {
    problems.push('no component is named root');
    return { surfaceId, root: null, problems };
  }
  return { surfaceId, root: build('root'), problems };
}
